import type { BeadCell, BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { matchColor, oklabDist, oklabToRgb, rgbToOklab } from './color-matcher';

export type OutlinePositionMode = 'inset' | 'outset';
export type OutlineColorStrategy = 'black' | 'white' | 'auto' | 'custom';

export interface PatternOutlineOptions {
  mode: OutlinePositionMode;
  colorStrategy: OutlineColorStrategy;
  customColorId?: string;
  /** Used to locate outer solid background when cells are not yet marked `isEmpty`. */
  bgTolerance?: number;
}

function srgbLuma(rgb: [number, number, number]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/**
 * Resolve the single target bead color ID to use for the contour outline.
 */
export function selectOutlineBeadColor(
  pattern: BeadPattern,
  isBgMask: Uint8Array,
  availablePalette: CompiledBeadColor[],
  lookupPalette: CompiledBeadColor[],
  strategy: OutlineColorStrategy,
  customColorId?: string,
): CompiledBeadColor | null {
  if (availablePalette.length === 0) return null;

  if (strategy === 'custom' && customColorId) {
    const found =
      availablePalette.find(c => c.id === customColorId) ??
      lookupPalette.find(c => c.id === customColorId);
    if (found) return found;
  }

  if (strategy === 'black') {
    return matchColor({ r: 10, g: 10, b: 12 }, availablePalette);
  }

  if (strategy === 'white') {
    return matchColor({ r: 252, g: 252, b: 252 }, availablePalette);
  }

  // 'auto': compute dominant foreground hue along the subject boundary and pick 1 harmonious dark shade
  const { width, height } = pattern.metadata;
  const colorMap = new Map(lookupPalette.map(c => [c.id, c]));
  let sumA = 0;
  let sumB = 0;
  let chromaWeightTotal = 0;
  let fgCount = 0;

  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const idx = r * width + c;
      if (isBgMask[idx]) continue;
      const cell = pattern.cells[r][c];
      if (cell.isEmpty || !cell.colorId) continue;

      // Weight boundary-adjacent foreground cells 3x so the outline harmonizes with outer garments/hair
      const touchesBg =
        r === 0 ||
        r === height - 1 ||
        c === 0 ||
        c === width - 1 ||
        isBgMask[idx - 1] === 1 ||
        isBgMask[idx + 1] === 1 ||
        isBgMask[idx - width] === 1 ||
        isBgMask[idx + width] === 1;
      const spatialWeight = touchesBg ? 3 : 1;

      const col = colorMap.get(cell.colorId);
      if (!col) continue;
      fgCount++;
      const ok = rgbToOklab(col.rgb[0], col.rgb[1], col.rgb[2]);
      const chroma = Math.hypot(ok.a, ok.b);
      if (chroma > 0.025) {
        const w = spatialWeight * (0.4 + chroma);
        sumA += ok.a * w;
        sumB += ok.b * w;
        chromaWeightTotal += w;
      }
    }
  }

  if (fgCount === 0 || chromaWeightTotal < 0.01) {
    // Achromatic subject -> clean charcoal/black outline
    return matchColor({ r: 24, g: 24, b: 28 }, availablePalette);
  }

  const meanA = sumA / chromaWeightTotal;
  const meanB = sumB / chromaWeightTotal;
  // Target a deep, rich comic-line shade in the same hue family (Oklab L ≈ 0.30, muted chroma)
  const targetRgb = oklabToRgb(0.30, meanA * 0.65, meanB * 0.65);

  // Restrict candidates to dark shades (luma <= 105) when available so outline always reads clearly
  const darkCandidates = availablePalette.filter(c => srgbLuma(c.rgb) <= 105);
  const pool = darkCandidates.length > 0 ? darkCandidates : availablePalette;
  return matchColor({ r: targetRgb[0], g: targetRgb[1], b: targetRgb[2] }, pool);
}

/**
 * Identify background cells (`1` = background, `0` = subject foreground).
 * - If the pattern already contains `isEmpty` cells, border-connected empty cells (plus significant
 *   interior cutouts >= 6 cells, such as arm gaps) form the background mask.
 * - Otherwise (solid background kept), estimates the dominant border bead color and runs a 4-neighbor
 *   border flood-fill to locate the subject silhouette without erasing the background cells.
 */
export function buildSilhouetteBackgroundMask(
  pattern: BeadPattern,
  lookupPalette: CompiledBeadColor[],
  bgTolerance: number = 22,
): Uint8Array | null {
  const { width, height } = pattern.metadata;
  const total = width * height;
  if (width <= 0 || height <= 0 || total === 0) return null;

  let hasAnyEmpty = false;
  for (let r = 0; r < height && !hasAnyEmpty; r++) {
    for (let c = 0; c < width; c++) {
      if (pattern.cells[r][c].isEmpty) {
        hasAnyEmpty = true;
        break;
      }
    }
  }

  const mask = new Uint8Array(total);

  if (hasAnyEmpty) {
    // Flood-fill empty components; keep border-touching empty space and interior cutouts >= 6 cells
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);

    for (let start = 0; start < total; start++) {
      if (visited[start]) continue;
      const sr = Math.floor(start / width);
      const sc = start - sr * width;
      if (!pattern.cells[sr][sc].isEmpty) continue;

      let head = 0;
      let tail = 0;
      let touchesBorder = false;
      const members: number[] = [];
      visited[start] = 1;
      queue[tail++] = start;

      while (head < tail) {
        const idx = queue[head++];
        members.push(idx);
        const c = idx % width;
        const r = (idx - c) / width;
        if (r === 0 || r === height - 1 || c === 0 || c === width - 1) {
          touchesBorder = true;
        }
        const pushIfEmpty = (nr: number, nc: number) => {
          const nIdx = nr * width + nc;
          if (visited[nIdx]) return;
          if (!pattern.cells[nr][nc].isEmpty) return;
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        };
        if (c > 0) pushIfEmpty(r, c - 1);
        if (c + 1 < width) pushIfEmpty(r, c + 1);
        if (r > 0) pushIfEmpty(r - 1, c);
        if (r + 1 < height) pushIfEmpty(r + 1, c);
      }

      if (touchesBorder || members.length >= 6) {
        for (const m of members) mask[m] = 1;
      }
    }

    const fgCount = total - mask.reduce((acc, v) => acc + v, 0);
    return fgCount > 0 ? mask : null;
  }

  // No empty cells: infer outer solid background via border flood-fill
  const colorMap = new Map(lookupPalette.map(c => [c.id, c]));
  const borderCounts = new Map<string, number>();
  const addBorder = (r: number, c: number) => {
    const cell = pattern.cells[r]?.[c];
    if (!cell || cell.isEmpty || !cell.colorId) return;
    borderCounts.set(cell.colorId, (borderCounts.get(cell.colorId) ?? 0) + 1);
  };
  for (let c = 0; c < width; c++) {
    addBorder(0, c);
    if (height > 1) addBorder(height - 1, c);
  }
  for (let r = 1; r < height - 1; r++) {
    addBorder(r, 0);
    if (width > 1) addBorder(r, width - 1);
  }

  let dominantId = '';
  let best = 0;
  for (const [id, count] of borderCounts) {
    if (count > best) {
      best = count;
      dominantId = id;
    }
  }
  if (!dominantId) return null;

  const bgColor = colorMap.get(dominantId);
  const bgOklab = bgColor ? rgbToOklab(bgColor.rgb[0], bgColor.rgb[1], bgColor.rgb[2]) : null;
  const oklabThreshold = Math.max(0.005, (bgTolerance / 255) * 0.62);

  const matchesBg = (cell: BeadCell): boolean => {
    if (cell.colorId === dominantId) return true;
    if (!bgOklab) return false;
    const c = colorMap.get(cell.colorId);
    if (!c) return false;
    return oklabDist(rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2]), bgOklab) <= oklabThreshold;
  };

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (r: number, c: number) => {
    const idx = r * width + c;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (!matchesBg(pattern.cells[r][c])) return;
    queue[tail++] = idx;
  };

  for (let c = 0; c < width; c++) {
    trySeed(0, c);
    if (height > 1) trySeed(height - 1, c);
  }
  for (let r = 1; r < height - 1; r++) {
    trySeed(r, 0);
    if (width > 1) trySeed(r, width - 1);
  }

  let bgCount = 0;
  while (head < tail) {
    const idx = queue[head++];
    mask[idx] = 1;
    bgCount++;
    const c = idx % width;
    const r = (idx - c) / width;
    if (c > 0) trySeed(r, c - 1);
    if (c + 1 < width) trySeed(r, c + 1);
    if (r > 0) trySeed(r - 1, c);
    if (r + 1 < height) trySeed(r + 1, c);
  }

  const fgRatio = (total - bgCount) / total;
  // Require a meaningful foreground subject (2%..96% of grid) so full-bleed landscapes aren't framed randomly
  if (bgCount === 0 || fgRatio < 0.02 || fgRatio > 0.96) {
    return null;
  }
  return mask;
}

/**
 * Apply a clean, pixel-art contour outline around the detected subject silhouette:
 * - `inset` ("收敛杂边"): replaces the outermost 4-neighbor-exposed ring of subject cells with
 *   a single uniform outline bead color — directly eliminating anti-aliasing fringe clutter!
 * - `outset` ("外扩包边"): places a crisp 1-bead 4-connected contour in the background ring
 *   immediately outside the subject (auto-expanding canvas by 1 cell on sides where subject touches border).
 */
export function applyPatternOutline(
  pattern: BeadPattern,
  availablePalette: CompiledBeadColor[],
  options: PatternOutlineOptions,
  fullLookupPalette?: CompiledBeadColor[],
): BeadPattern {
  const lookup = fullLookupPalette && fullLookupPalette.length > 0 ? fullLookupPalette : availablePalette;
  const bgMask = buildSilhouetteBackgroundMask(pattern, lookup, options.bgTolerance ?? 22);
  if (!bgMask) return pattern;

  const outlineColor = selectOutlineBeadColor(
    pattern,
    bgMask,
    availablePalette,
    lookup,
    options.colorStrategy,
    options.customColorId,
  );
  if (!outlineColor) return pattern;

  const { width, height } = pattern.metadata;

  if (options.mode === 'inset') {
    const nextCells: BeadCell[][] = pattern.cells.map(row => row.map(c => ({ ...c })));
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const idx = r * width + c;
        if (bgMask[idx] === 1) continue;
        // A foreground cell is on the outer contour if any 4-orthogonal neighbor is background
        const touchesBg =
          (r > 0 && bgMask[idx - width] === 1) ||
          (r + 1 < height && bgMask[idx + width] === 1) ||
          (c > 0 && bgMask[idx - 1] === 1) ||
          (c + 1 < width && bgMask[idx + 1] === 1);
        if (touchesBg) {
          nextCells[r][c] = { colorId: outlineColor.id };
        }
      }
    }
    return { ...pattern, cells: nextCells };
  }

  // mode === 'outset': auto-pad by 1 cell on any border touched by the foreground subject (when under 200 max)
  let padTop = 0;
  let padBottom = 0;
  let padLeft = 0;
  let padRight = 0;

  for (let c = 0; c < width; c++) {
    if (bgMask[c] === 0) padTop = 1;
    if (bgMask[(height - 1) * width + c] === 0) padBottom = 1;
  }
  for (let r = 0; r < height; r++) {
    if (bgMask[r * width] === 0) padLeft = 1;
    if (bgMask[r * width + (width - 1)] === 0) padRight = 1;
  }

  if (width + padLeft + padRight > 200) {
    padLeft = 0;
    padRight = 0;
  }
  if (height + padTop + padBottom > 200) {
    padTop = 0;
    padBottom = 0;
  }

  const newW = width + padLeft + padRight;
  const newH = height + padTop + padBottom;

  // Determine default fill cell for newly padded border ring (empty if pattern uses empty bg, else border color)
  const hasEmptyBg = pattern.cells.some(row => row.some(c => c.isEmpty));
  const padFillCell: BeadCell = hasEmptyBg
    ? { colorId: '', isEmpty: true }
    : { colorId: pattern.cells[0][0].colorId };

  const paddedCells: BeadCell[][] = Array.from({ length: newH }, (_, nr) =>
    Array.from({ length: newW }, (_, nc) => {
      const sr = nr - padTop;
      const sc = nc - padLeft;
      if (sr >= 0 && sr < height && sc >= 0 && sc < width) {
        return { ...pattern.cells[sr][sc] };
      }
      return { ...padFillCell };
    })
  );

  const paddedBg = new Uint8Array(newW * newH);
  paddedBg.fill(1);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      paddedBg[(r + padTop) * newW + (c + padLeft)] = bgMask[r * width + c];
    }
  }

  // 4-connected outer contour: clean rounded pixel-art corners without heavy 2x2 L-block jaggies
  for (let nr = 0; nr < newH; nr++) {
    for (let nc = 0; nc < newW; nc++) {
      const idx = nr * newW + nc;
      if (paddedBg[idx] === 0) continue;
      const touchesFg =
        (nr > 0 && paddedBg[idx - newW] === 0) ||
        (nr + 1 < newH && paddedBg[idx + newW] === 0) ||
        (nc > 0 && paddedBg[idx - 1] === 0) ||
        (nc + 1 < newW && paddedBg[idx + 1] === 0);
      if (touchesFg) {
        paddedCells[nr][nc] = { colorId: outlineColor.id };
      }
    }
  }

  return {
    ...pattern,
    metadata: {
      ...pattern.metadata,
      width: newW,
      height: newH,
    },
    cells: paddedCells,
  };
}
