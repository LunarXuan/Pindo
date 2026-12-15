import type { BeadCell, BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { oklabDist, rgbToOklab } from './color-matcher';

export interface SolidBackgroundRemovalOptions {
  /** Perceptual RGB distance tolerance (default 22, typical range 5..65). */
  tolerance?: number;
  /** Minimum alpha to treat a pixel as opaque candidate background (default 16). */
  minOpaqueAlpha?: number;
}

export interface SolidBackgroundRemovalResult {
  removedPixels: number;
  detectedBackgroundRgb: [number, number, number] | null;
}

/**
 * Redmean-weighted perceptual sRGB distance (~0..765 scaled to 0..255 equivalent).
 * Fast for full-resolution pixel flood-fill while matching human color sensitivity better than plain Euclidean RGB.
 */
export function perceptualRgbDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const wr = 2 + rMean / 256;
  const wg = 4;
  const wb = 2 + (255 - rMean) / 256;
  // Normalize by 1/sqrt(8) so pure grayscale delta equals |dL| in [0..255]
  return Math.sqrt((wr * dr * dr + wg * dg * dg + wb * db * db) * 0.125);
}

/**
 * Estimate dominant solid color along the 4 image borders using 6-bit RGB quantization bins.
 * Returns null if the border is already mostly transparent.
 */
export function detectDominantBorderColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  minOpaqueAlpha: number = 16,
): [number, number, number] | null {
  if (width <= 0 || height <= 0 || data.length !== width * height * 4) return null;

  const bins = new Map<number, { count: number; sumR: number; sumG: number; sumB: number }>();
  let opaqueBorderSamples = 0;

  const addPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < minOpaqueAlpha) return;
    opaqueBorderSamples++;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // 5-bit per channel (step = 8) merges minor JPEG ringing along borders
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hit = bins.get(key);
    if (hit) {
      hit.count++;
      hit.sumR += r;
      hit.sumG += g;
      hit.sumB += b;
    } else {
      bins.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
    }
  };

  for (let x = 0; x < width; x++) {
    addPixel(x, 0);
    if (height > 1) addPixel(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    addPixel(0, y);
    if (width > 1) addPixel(width - 1, y);
  }

  if (opaqueBorderSamples === 0 || bins.size === 0) return null;

  let best = { count: 0, sumR: 0, sumG: 0, sumB: 0 };
  for (const entry of bins.values()) {
    if (entry.count > best.count) best = entry;
  }

  return [
    Math.round(best.sumR / best.count),
    Math.round(best.sumG / best.count),
    Math.round(best.sumB / best.count),
  ];
}

/**
 * Border-connected 4-neighbor flood-fill background removal (in-place alpha = 0).
 * Only removes background pixels connected to the outer frame border so enclosed interior
 * regions of the same color (e.g., white eyes or white shirt inside an outline) stay intact.
 */
export function removeSolidBorderBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: SolidBackgroundRemovalOptions = {},
): SolidBackgroundRemovalResult {
  const tolerance = Math.max(0, options.tolerance ?? 22);
  const minOpaqueAlpha = options.minOpaqueAlpha ?? 16;

  if (width <= 0 || height <= 0 || data.length !== width * height * 4) {
    return { removedPixels: 0, detectedBackgroundRgb: null };
  }

  const bgRgb = detectDominantBorderColor(data, width, height, minOpaqueAlpha);
  if (!bgRgb) {
    return { removedPixels: 0, detectedBackgroundRgb: null };
  }

  const [bgR, bgG, bgB] = bgRgb;
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  let removedPixels = 0;

  const matchesBg = (pixelIdx: number): boolean => {
    const o = pixelIdx * 4;
    if (data[o + 3] < minOpaqueAlpha) return true;
    return perceptualRgbDistance(data[o], data[o + 1], data[o + 2], bgR, bgG, bgB) <= tolerance;
  };

  const tryEnqueue = (pixelIdx: number) => {
    if (visited[pixelIdx]) return;
    visited[pixelIdx] = 1;
    if (!matchesBg(pixelIdx)) return;
    queue[tail++] = pixelIdx;
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x);
    if (height > 1) tryEnqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueue(y * width);
    if (width > 1) tryEnqueue(y * width + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const o = idx * 4;
    if (data[o + 3] !== 0) {
      data[o + 3] = 0;
      removedPixels++;
    }

    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryEnqueue(idx - 1);
    if (x + 1 < width) tryEnqueue(idx + 1);
    if (y > 0) tryEnqueue(idx - width);
    if (y + 1 < height) tryEnqueue(idx + width);
  }

  return { removedPixels, detectedBackgroundRgb: bgRgb };
}

/**
 * Grid-level border flood-fill background removal for recognized bead patterns.
 * Marks outer border-connected background cells as `{ colorId: '', isEmpty: true }`.
 */
export function removePatternBorderBackground(
  pattern: BeadPattern,
  palette: CompiledBeadColor[],
  tolerance: number = 22,
): BeadPattern {
  const { width, height } = pattern.metadata;
  if (width <= 0 || height <= 0 || pattern.cells.length !== height) return pattern;

  const colorMap = new Map(palette.map(c => [c.id, c]));
  const borderCounts = new Map<string, number>();

  const countCell = (r: number, c: number) => {
    const cell = pattern.cells[r]?.[c];
    if (!cell || cell.isEmpty || !cell.colorId) return;
    borderCounts.set(cell.colorId, (borderCounts.get(cell.colorId) ?? 0) + 1);
  };

  for (let c = 0; c < width; c++) {
    countCell(0, c);
    if (height > 1) countCell(height - 1, c);
  }
  for (let r = 1; r < height - 1; r++) {
    countCell(r, 0);
    if (width > 1) countCell(r, width - 1);
  }

  let dominantId = '';
  let bestCount = 0;
  for (const [id, count] of borderCounts) {
    if (count > bestCount) {
      bestCount = count;
      dominantId = id;
    }
  }
  if (!dominantId) return pattern;

  const bgColor = colorMap.get(dominantId);
  const bgOklab = bgColor ? rgbToOklab(bgColor.rgb[0], bgColor.rgb[1], bgColor.rgb[2]) : null;
  // Map UI tolerance (5..65) to Oklab distance (~0.015..0.16)
  const oklabThreshold = Math.max(0.005, (tolerance / 255) * 0.62);

  const matchesGridBg = (cell: BeadCell): boolean => {
    if (cell.isEmpty || !cell.colorId) return true;
    if (cell.colorId === dominantId) return true;
    if (!bgOklab) return false;
    const c = colorMap.get(cell.colorId);
    if (!c) return false;
    return oklabDist(rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2]), bgOklab) <= oklabThreshold;
  };

  const nextCells: BeadCell[][] = pattern.cells.map(row => row.map(cell => ({ ...cell })));
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (r: number, c: number) => {
    const idx = r * width + c;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (!matchesGridBg(nextCells[r][c])) return;
    queue[tail++] = idx;
  };

  for (let c = 0; c < width; c++) {
    tryPush(0, c);
    if (height > 1) tryPush(height - 1, c);
  }
  for (let r = 1; r < height - 1; r++) {
    tryPush(r, 0);
    if (width > 1) tryPush(r, width - 1);
  }

  while (head < tail) {
    const idx = queue[head++];
    const c = idx % width;
    const r = (idx - c) / width;
    nextCells[r][c] = { colorId: '', isEmpty: true };

    if (c > 0) tryPush(r, c - 1);
    if (c + 1 < width) tryPush(r, c + 1);
    if (r > 0) tryPush(r - 1, c);
    if (r + 1 < height) tryPush(r + 1, c);
  }

  return {
    ...pattern,
    cells: nextCells,
  };
}
