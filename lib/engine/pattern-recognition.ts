import type { BeadCell, BeadPattern, CompiledBeadColor, BeadBrand } from '@/lib/types/bead';
import {
  linearToSrgb,
  matchColor,
  oklabDistSq,
  rgbToOklab,
  srgbToLinear,
  type OklabColor,
} from './color-matcher';
import { downscale } from './downscaler';

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface Grid {
  xLines: number[];
  yLines: number[];
  w: number;
  h: number;
  source: 'auto' | 'manual';
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1)];
}

function imageToImageData(file: File): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('无法读取图片像素。'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(ctx.getImageData(0, 0, canvas.width, canvas.height));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败。'));
    };
    img.src = url;
  });
}

function cropImageDataToContent(imgData: ImageData): ImageData {
  const { width, height, data } = imgData;
  const cornerSamples: Rgb[] = [];
  const cornerSize = Math.max(2, Math.round(Math.min(width, height) * 0.025));
  const addCorner = (x0: number, y0: number) => {
    for (let y = y0; y < Math.min(height, y0 + cornerSize); y++) {
      for (let x = x0; x < Math.min(width, x0 + cornerSize); x++) {
        const o = (y * width + x) * 4;
        cornerSamples.push({ r: data[o], g: data[o + 1], b: data[o + 2] });
      }
    }
  };
  addCorner(0, 0);
  addCorner(Math.max(0, width - cornerSize), 0);
  addCorner(0, Math.max(0, height - cornerSize));
  addCorner(Math.max(0, width - cornerSize), Math.max(0, height - cornerSize));

  const bg: Rgb = {
    r: median(cornerSamples.map(p => p.r)),
    g: median(cornerSamples.map(p => p.g)),
    b: median(cornerSamples.map(p => p.b)),
  };

  let minX = width, minY = height, maxX = -1, maxY = -1;
  const threshold = 26;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const dr = data[o] - bg.r;
      const dg = data[o + 1] - bg.g;
      const db = data[o + 2] - bg.b;
      const diff = Math.sqrt(dr * dr + dg * dg + db * db);
      if (diff > threshold) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  if (maxX < minX || maxY < minY) return imgData;
  const margin = Math.round(Math.min(width, height) * 0.01);
  minX = clamp(minX - margin, 0, width - 1);
  minY = clamp(minY - margin, 0, height - 1);
  maxX = clamp(maxX + margin, 0, width - 1);
  maxY = clamp(maxY + margin, 0, height - 1);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  // Do not crop tiny margins; it is safer to preserve user-provided geometry.
  if (cropW > width * 0.94 && cropH > height * 0.94) return imgData;

  const canvas = document.createElement('canvas');
  canvas.width = cropW;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return imgData;
  const cropped = ctx.createImageData(cropW, cropH);
  for (let y = 0; y < cropH; y++) {
    const src = ((minY + y) * width + minX) * 4;
    const dst = y * cropW * 4;
    cropped.data.set(data.subarray(src, src + cropW * 4), dst);
  }
  return cropped;
}

function buildLineScores(imgData: PixelBuffer, axis: 'x' | 'y') {
  const { width, height, data } = imgData;
  const len = axis === 'x' ? width : height;
  const cross = axis === 'x' ? height : width;
  const scores = new Float32Array(len);

  for (let p = 1; p < len - 1; p++) {
    let score = 0;
    for (let q = 0; q < cross; q++) {
      const x = axis === 'x' ? p : q;
      const y = axis === 'x' ? q : p;
      const o = (y * width + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const neutralDark = max < 215 && max - min < 90;

      const before = axis === 'x' ? o - 4 : o - width * 4;
      const after = axis === 'x' ? o + 4 : o + width * 4;
      const gray0 = 0.299 * data[before] + 0.587 * data[before + 1] + 0.114 * data[before + 2];
      const gray1 = 0.299 * r + 0.587 * g + 0.114 * b;
      const gray2 = 0.299 * data[after] + 0.587 * data[after + 1] + 0.114 * data[after + 2];
      const edge = Math.abs(gray1 - gray0) + Math.abs(gray2 - gray1);

      if (neutralDark) score += 0.85;
      if (edge > 20) score += 0.55;
    }
    scores[p] = score;
  }

  return scores;
}

function groupRuns(items: { pos: number; score: number }[]) {
  const runs: { pos: number; width: number; score: number }[] = [];
  let current: { pos: number; score: number }[] = [];
  for (const item of items) {
    if (!current.length || item.pos <= current[current.length - 1].pos + 1) {
      current.push(item);
    } else {
      runs.push(weightRun(current));
      current = [item];
    }
  }
  if (current.length) runs.push(weightRun(current));
  return runs;
}

function weightRun(run: { pos: number; score: number }[]) {
  const total = run.reduce((s, x) => s + x.score, 0) || 1;
  return {
    pos: Math.round(run.reduce((s, x) => s + x.pos * x.score, 0) / total),
    width: run[run.length - 1].pos - run[0].pos + 1,
    score: total,
  };
}

function linePeaks(scores: Float32Array) {
  const values = Array.from(scores);
  const maxScore = Math.max(...values);
  if (maxScore <= 0) return [];
  const threshold = Math.max(percentile(values, 0.88), maxScore * 0.18);
  const runs = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] >= threshold) runs.push({ pos: i, score: scores[i] });
  }
  return groupRuns(runs).filter(r => r.width <= 10).sort((a, b) => a.pos - b.pos);
}

function stableLines(lines: number[]) {
  if (lines.length < 3) return false;
  const diffs: number[] = [];
  for (let i = 1; i < lines.length; i++) diffs.push(lines[i] - lines[i - 1]);
  const step = median(diffs);
  if (step < 6) return false;
  const tolerance = Math.max(3, step * 0.22);
  return diffs.filter(d => Math.abs(d - step) <= tolerance).length / diffs.length >= 0.82;
}

function findPeakNear(peaks: { pos: number; score: number }[], expected: number, tolerance: number) {
  let best: { pos: number; score: number } | null = null;
  let bestDist = Infinity;
  for (const peak of peaks) {
    const d = Math.abs(peak.pos - expected);
    if (d <= tolerance && d < bestDist) {
      best = peak;
      bestDist = d;
    }
  }
  return best;
}

function inferLines(scores: Float32Array) {
  const peaks = linePeaks(scores);
  if (peaks.length < 3) return null;

  const diffs: number[] = [];
  for (let i = 0; i < peaks.length; i++) {
    for (let j = i + 1; j < peaks.length; j++) {
      const d = peaks[j].pos - peaks[i].pos;
      if (d >= 6 && d <= 80) diffs.push(Math.round(d));
      if (d > 80) break;
    }
  }
  if (!diffs.length) return null;

  const buckets = new Map<number, number>();
  for (const d of diffs) buckets.set(d, (buckets.get(d) || 0) + 1);
  const stepCandidates = [...buckets.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([step]) => step);

  let best: { lines: number[]; score: number } | null = null;
  for (const step of stepCandidates) {
    const tolerance = Math.max(3, step * 0.22);
    for (const start of peaks) {
      const lines: number[] = [];
      let expected = start.pos;
      while (expected >= -tolerance) expected -= step;
      expected += step;
      while (expected <= scores.length - 1 + tolerance) {
        const peak = findPeakNear(peaks, expected, tolerance);
        lines.push(peak?.pos ?? Math.round(expected));
        expected += step;
      }
      const unique = [...new Set(lines.filter(v => v >= 0 && v < scores.length))].sort((a, b) => a - b);
      if (unique.length < 4 || !stableLines(unique)) continue;
      const strength = unique.reduce((s, p) => s + (scores[p] || 0), 0);
      const score = unique.length * 10000 + strength;
      if (!best || score > best.score) best = { lines: unique, score };
    }
  }

  return best?.lines ?? null;
}

function buildEvenGrid(imgData: PixelBuffer, w: number, h: number): Grid {
  const xLines: number[] = [];
  const yLines: number[] = [];
  for (let x = 0; x <= w; x++) xLines.push(clamp(Math.round((imgData.width * x) / w), 0, imgData.width));
  for (let y = 0; y <= h; y++) yLines.push(clamp(Math.round((imgData.height * y) / h), 0, imgData.height));
  xLines[w] = imgData.width;
  yLines[h] = imgData.height;
  return { xLines, yLines, w, h, source: 'manual' };
}

function detectGrid(imgData: PixelBuffer): Grid | null {
  const xLines = inferLines(buildLineScores(imgData, 'x'));
  const yLines = inferLines(buildLineScores(imgData, 'y'));
  if (!xLines || !yLines) return null;
  if (!stableLines(xLines) || !stableLines(yLines)) return null;
  const w = xLines.length - 1;
  const h = yLines.length - 1;
  if (w < 2 || h < 2 || w > 220 || h > 220) return null;
  return { xLines, yLines, w, h, source: 'auto' };
}

interface CellSample {
  r: number;
  g: number;
  b: number;
  ok: OklabColor;
  ringWeight: number;
}

/**
 * Extracts the true bead fill color of a grid cell while rejecting printed center
 * color-code text, anti-aliased text fringes, grid borders, and JPEG/glare outliers.
 *
 * Strategy:
 * 1. Sample interior [14%, 86%] to skip grid borders.
 * 2. Give the outer interior ring higher mode weight than dead center (where code text lives).
 * 3. Find the densest 3x3x3 Oklab neighborhood (immune to hard RGB bin-boundary splitting).
 * 4. Compute channel-wise median of inliers around that dominant Oklab mode.
 */
export function sampleCellColor(
  imgData: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): [number, number, number] {
  const { width, height, data } = imgData;
  const cellW = Math.max(1, x1 - x0);
  const cellH = Math.max(1, y1 - y0);

  const left = x0 + cellW * 0.14;
  const right = x0 + cellW * 0.86;
  const top = y0 + cellH * 0.14;
  const bottom = y0 + cellH * 0.86;
  const sampleCols = Math.max(5, Math.min(16, Math.round(cellW * 0.65)));
  const sampleRows = Math.max(5, Math.min(16, Math.round(cellH * 0.65)));

  const cx = (left + right) * 0.5;
  const cy = (top + bottom) * 0.5;
  const rx = Math.max(1, (right - left) * 0.5);
  const ry = Math.max(1, (bottom - top) * 0.5);

  const samples: CellSample[] = [];
  // Fine Oklab grid (~0.036 per step) used only for 3x3x3 density mode finding
  const bins = new Map<number, {
    qL: number;
    qA: number;
    qB: number;
    weight: number;
    sumL: number;
    sumA: number;
    sumB: number;
  }>();

  const packBin = (qL: number, qA: number, qB: number) =>
    ((qL + 64) << 16) | ((qA + 64) << 8) | (qB + 64);

  for (let row = 0; row < sampleRows; row++) {
    for (let col = 0; col < sampleCols; col++) {
      const sx = clamp(Math.floor(left + ((col + 0.5) / sampleCols) * (right - left)), 0, width - 1);
      const sy = clamp(Math.floor(top + ((row + 0.5) / sampleRows) * (bottom - top)), 0, height - 1);
      const o = (sy * width + sx) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const ok = rgbToOklab(r, g, b);

      // Printed color codes live near the cell center; bias mode search toward the outer fill ring
      const nx = (sx - cx) / rx;
      const ny = (sy - cy) / ry;
      const distSq = nx * nx + ny * ny;
      const ringWeight = distSq >= 0.28 ? 1.3 : 0.8;

      samples.push({ r, g, b, ok, ringWeight });

      const qL = Math.round(ok.L * 28);
      const qA = Math.round(ok.a * 28);
      const qB = Math.round(ok.b * 28);
      const key = packBin(qL, qA, qB);
      const bin = bins.get(key);
      if (bin) {
        bin.weight += ringWeight;
        bin.sumL += ok.L * ringWeight;
        bin.sumA += ok.a * ringWeight;
        bin.sumB += ok.b * ringWeight;
      } else {
        bins.set(key, {
          qL,
          qA,
          qB,
          weight: ringWeight,
          sumL: ok.L * ringWeight,
          sumA: ok.a * ringWeight,
          sumB: ok.b * ringWeight,
        });
      }
    }
  }

  if (samples.length === 0) {
    const x = clamp(Math.round((x0 + x1) * 0.5), 0, width - 1);
    const y = clamp(Math.round((y0 + y1) * 0.5), 0, height - 1);
    const o = (y * width + x) * 4;
    return [data[o], data[o + 1], data[o + 2]];
  }

  // Evaluate 3x3x3 neighborhood density around each occupied Oklab bin
  let bestWeight = -1;
  let modeL = 0;
  let modeA = 0;
  let modeB = 0;

  for (const bin of bins.values()) {
    let wSum = 0;
    let lSum = 0;
    let aSum = 0;
    let bSum = 0;

    for (let dL = -1; dL <= 1; dL++) {
      for (let dA = -1; dA <= 1; dA++) {
        for (let dB = -1; dB <= 1; dB++) {
          const nb = bins.get(packBin(bin.qL + dL, bin.qA + dA, bin.qB + dB));
          if (!nb) continue;
          const k = dL === 0 && dA === 0 && dB === 0 ? 1 : 0.7;
          wSum += nb.weight * k;
          lSum += nb.sumL * k;
          aSum += nb.sumA * k;
          bSum += nb.sumB * k;
        }
      }
    }

    if (wSum > bestWeight) {
      bestWeight = wSum;
      modeL = lSum / wSum;
      modeA = aSum / wSum;
      modeB = bSum / wSum;
    }
  }

  const modeOk: OklabColor = { L: modeL, a: modeA, b: modeB };
  const inlierRadiusSq = 0.065 * 0.065;
  const inliers = samples.filter(s => oklabDistSq(s.ok, modeOk) <= inlierRadiusSq);
  const chosen = inliers.length >= Math.max(3, samples.length * 0.25) ? inliers : samples;

  return [
    Math.round(median(chosen.map(s => s.r))),
    Math.round(median(chosen.map(s => s.g))),
    Math.round(median(chosen.map(s => s.b))),
  ];
}

/**
 * Detects a uniform warm/cool paper lighting cast (common in photographed charts)
 * from bright near-neutral pixels, returning a gentle linear-RGB von Kries gain.
 * Returns [1, 1, 1] (no-op) on clean digital screenshots or charts without neutral white.
 */
export function estimateWhiteBalanceGain(samples: Rgb[], imgData?: PixelBuffer): [number, number, number] {
  const candidates: Rgb[] = [];

  if (imgData && imgData.width >= 16 && imgData.height >= 16) {
    const { width, height, data } = imgData;
    const band = Math.max(2, Math.min(10, Math.round(Math.min(width, height) * 0.02)));
    const stepX = Math.max(1, Math.floor(width / 80));
    const stepY = Math.max(1, Math.floor(height / 80));

    const inspect = (x: number, y: number) => {
      const o = (y * width + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 185 || min < 135 || max - min > 65) return;
      const ok = rgbToOklab(r, g, b);
      if (ok.L >= 0.78 && Math.hypot(ok.a, ok.b) <= 0.085) {
        candidates.push({ r, g, b });
      }
    };

    for (let x = 0; x < width; x += stepX) {
      for (let y = 0; y < band; y++) inspect(x, y);
      for (let y = height - band; y < height; y++) inspect(x, y);
    }
    for (let y = band; y < height - band; y += stepY) {
      for (let x = 0; x < band; x++) inspect(x, y);
      for (let x = width - band; x < width; x++) inspect(x, y);
    }
  }

  if (candidates.length < 12) {
    for (const s of samples) {
      const max = Math.max(s.r, s.g, s.b);
      const min = Math.min(s.r, s.g, s.b);
      if (max < 185 || min < 135 || max - min > 65) continue;
      const ok = rgbToOklab(s.r, s.g, s.b);
      if (ok.L >= 0.78 && Math.hypot(ok.a, ok.b) <= 0.085) {
        candidates.push(s);
      }
    }
  }

  if (candidates.length < 8) return [1, 1, 1];

  const wr = median(candidates.map(c => c.r));
  const wg = median(candidates.map(c => c.g));
  const wb = median(candidates.map(c => c.b));
  const spread = Math.max(wr, wg, wb) - Math.min(wr, wg, wb);

  // Clean digital neutral white -> strict no-op; strongly colored margin -> do not distort
  if (spread < 8 || spread > 60) return [1, 1, 1];

  const lr = Math.max(0.05, srgbToLinear(wr));
  const lg = Math.max(0.05, srgbToLinear(wg));
  const lb = Math.max(0.05, srgbToLinear(wb));
  const target = (lr + lg + lb) / 3;

  return [
    clamp(target / lr, 0.85, 1.20),
    clamp(target / lg, 0.85, 1.20),
    clamp(target / lb, 0.85, 1.20),
  ];
}

export function applyWhiteBalance(samples: Rgb[], gain: [number, number, number]): Rgb[] {
  const [gr, gg, gb] = gain;
  if (gr === 1 && gg === 1 && gb === 1) return samples;
  return samples.map(s => ({
    r: linearToSrgb(clamp(srgbToLinear(s.r) * gr, 0, 1)),
    g: linearToSrgb(clamp(srgbToLinear(s.g) * gg, 0, 1)),
    b: linearToSrgb(clamp(srgbToLinear(s.b) * gb, 0, 1)),
  }));
}

/**
 * Adaptive cross-cell clustering in Oklab perceptual space.
 * Replaces 6-bit RGB hard binning so slight JPEG/screenshot variations merge cleanly
 * without splitting across arbitrary power-of-2 RGB bin boundaries (e.g. 127 vs 128).
 */
export function clusterSamplesOklab(
  samples: Rgb[],
  threshold = 0.022
): { clusterIndices: number[]; centroids: Rgb[] } {
  const uniqueMap = new Map<number, { r: number; g: number; b: number; count: number; idx: number }>();
  const sampleUniqueIdx = new Int32Array(samples.length);
  const uniques: { r: number; g: number; b: number; count: number; ok: OklabColor; origIdx: number }[] = [];

  for (let i = 0; i < samples.length; i++) {
    const { r, g, b } = samples[i];
    const key = (r << 16) | (g << 8) | b;
    let entry = uniqueMap.get(key);
    if (!entry) {
      const idx = uniques.length;
      entry = { r, g, b, count: 1, idx };
      uniqueMap.set(key, entry);
      uniques.push({ r, g, b, count: 1, ok: rgbToOklab(r, g, b), origIdx: idx });
    } else {
      entry.count++;
      uniques[entry.idx].count++;
    }
    sampleUniqueIdx[i] = entry.idx;
  }

  // Sort by descending frequency so dominant bead colors become stable cluster seeds
  const sorted = [...uniques].sort((a, b) => b.count - a.count);
  const threshSq = threshold * threshold;
  const maxSeedDistSq = (threshold * 1.35) * (threshold * 1.35);

  const clusters: {
    seedOk: OklabColor;
    meanOk: OklabColor;
    sumL: number;
    sumA: number;
    sumB: number;
    sumR: number;
    sumG: number;
    sumB_rgb: number;
    weight: number;
  }[] = [];

  const uniqueToCluster = new Int32Array(uniques.length);

  for (const u of sorted) {
    let bestCluster = -1;
    let bestDistSq = threshSq;

    for (let c = 0; c < clusters.length; c++) {
      const cl = clusters[c];
      const dMeanSq = oklabDistSq(u.ok, cl.meanOk);
      if (dMeanSq <= bestDistSq && oklabDistSq(u.ok, cl.seedOk) <= maxSeedDistSq) {
        bestDistSq = dMeanSq;
        bestCluster = c;
      }
    }

    if (bestCluster >= 0) {
      const cl = clusters[bestCluster];
      cl.weight += u.count;
      cl.sumL += u.ok.L * u.count;
      cl.sumA += u.ok.a * u.count;
      cl.sumB += u.ok.b * u.count;
      cl.sumR += u.r * u.count;
      cl.sumG += u.g * u.count;
      cl.sumB_rgb += u.b * u.count;
      cl.meanOk = {
        L: cl.sumL / cl.weight,
        a: cl.sumA / cl.weight,
        b: cl.sumB / cl.weight,
      };
      uniqueToCluster[u.origIdx] = bestCluster;
    } else {
      const cIdx = clusters.length;
      clusters.push({
        seedOk: u.ok,
        meanOk: { ...u.ok },
        sumL: u.ok.L * u.count,
        sumA: u.ok.a * u.count,
        sumB: u.ok.b * u.count,
        sumR: u.r * u.count,
        sumG: u.g * u.count,
        sumB_rgb: u.b * u.count,
        weight: u.count,
      });
      uniqueToCluster[u.origIdx] = cIdx;
    }
  }

  const centroids: Rgb[] = clusters.map(cl => ({
    r: Math.round(cl.sumR / cl.weight),
    g: Math.round(cl.sumG / cl.weight),
    b: Math.round(cl.sumB_rgb / cl.weight),
  }));

  const clusterIndices = new Array<number>(samples.length);
  for (let i = 0; i < samples.length; i++) {
    clusterIndices[i] = uniqueToCluster[sampleUniqueIdx[i]];
  }

  return { clusterIndices, centroids };
}

export interface RecognizePatternOptions {
  brand: BeadBrand;
  width: number;
  height: number;
  palette: CompiledBeadColor[];
  preferAutoGrid?: boolean;
}

export interface RecognizePatternResult {
  pattern: BeadPattern;
  palette: CompiledBeadColor[];
  gridSource: 'auto' | 'manual' | 'auto-cropped' | 'manual-cropped';
}

export function samplesToCells(
  samples: Rgb[],
  w: number,
  h: number,
  palette: CompiledBeadColor[],
  opts?: { clusterThreshold?: number }
): BeadCell[][] {
  const { clusterIndices, centroids } = clusterSamplesOklab(samples, opts?.clusterThreshold ?? 0.022);
  const clusterColorIds = centroids.map(rgb => matchColor(rgb, palette).id);

  const cells: BeadCell[][] = [];
  for (let y = 0; y < h; y++) {
    const row: BeadCell[] = [];
    for (let x = 0; x < w; x++) {
      const cIdx = clusterIndices[y * w + x];
      row.push({ colorId: clusterColorIds[cIdx] });
    }
    cells.push(row);
  }
  return cells;
}

export async function recognizePatternFromImage(file: File, opts: RecognizePatternOptions): Promise<RecognizePatternResult> {
  if (!opts.palette.length) throw new Error('当前色板为空，无法识别图纸颜色。');
  const imgData = await imageToImageData(file);
  const croppedData = cropImageDataToContent(imgData);
  const originalGrid = opts.preferAutoGrid === false ? null : detectGrid(imgData);
  const croppedGrid = !originalGrid && opts.preferAutoGrid !== false && croppedData !== imgData ? detectGrid(croppedData) : null;
  const workData = originalGrid ? imgData : croppedData;
  const autoGrid = originalGrid ?? croppedGrid;
  const grid = autoGrid ?? buildEvenGrid(workData, opts.width, opts.height);
  const gridSource: RecognizePatternResult['gridSource'] = originalGrid
    ? 'auto'
    : croppedGrid
      ? 'auto-cropped'
      : croppedData !== imgData
        ? 'manual-cropped'
        : 'manual';

  let samples: Rgb[] = [];
  if (!autoGrid) {
    // No printed grid: use the same dominant downscale strategy as 主色模式.
    samples = downscale(workData.data, workData.width, workData.height, grid.w, grid.h, 'dominant');
  } else {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const rgb = sampleCellColor(workData, grid.xLines[x], grid.yLines[y], grid.xLines[x + 1], grid.yLines[y + 1]);
        samples.push({ r: rgb[0], g: rgb[1], b: rgb[2] });
      }
    }
  }

  // Gently neutralize global warm/cool paper cast if photographed; strict no-op on clean digital charts
  const wbGain = estimateWhiteBalanceGain(samples, imgData);
  const normalizedSamples = applyWhiteBalance(samples, wbGain);
  const cells = samplesToCells(normalizedSamples, grid.w, grid.h, opts.palette);

  return {
    palette: opts.palette,
    gridSource,
    pattern: {
      version: 1,
      metadata: {
        brand: opts.brand,
        width: grid.w,
        height: grid.h,
        dithering: 'none',
        background: 'white',
        createdAt: new Date().toISOString(),
      },
      cells,
    },
  };
}
