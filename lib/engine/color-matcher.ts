import type { CompiledBeadColor } from '@/lib/types/bead';
import type { DownscaledPixel } from './downscaler';

export interface LabColor {
  L: number;
  a: number;
  b: number;
}

export interface OklabColor {
  L: number;
  a: number;
  b: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const POW25_7 = 6103515625; // 25^7

// Precomputed sRGB [0..255] -> linear [0..1] lookup table
const SRGB_TO_LINEAR_LUT = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LINEAR_LUT[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function srgbToLinear(c: number): number {
  const clamped = c <= 0 ? 0 : c >= 255 ? 255 : c;
  const idx = clamped | 0;
  if (idx === clamped) return SRGB_TO_LINEAR_LUT[idx];
  const s = clamped / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(v: number): number {
  const clamped = v <= 0 ? 0 : v >= 1 ? 1 : v;
  const s = clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

export function linearRgbToOklab(lr: number, lg: number, lb: number): OklabColor {
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

export function rgbToOklab(r: number, g: number, b: number): OklabColor {
  return linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
}

export function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

export function oklabDistSq(c1: OklabColor, c2: OklabColor): number {
  const dL = c1.L - c2.L;
  const da = c1.a - c2.a;
  const db = c1.b - c2.b;
  return dL * dL + da * da + db * db;
}

export function oklabDist(c1: OklabColor, c2: OklabColor): number {
  return Math.sqrt(oklabDistSq(c1, c2));
}

export function rgbToLab(r: number, g: number, b: number): LabColor {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const x = lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375;
  const y = lr * 0.2126729 + lg * 0.7151522 + lb * 0.0721750;
  const z = lr * 0.0193339 + lg * 0.1191920 + lb * 0.9503041;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.95047);
  const fy = f(y);
  const fz = f(z / 1.08883);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/**
 * Exact CIEDE2000 color-difference formula (Sharma, Wu, Dalal 2005),
 * including proper zero-chroma hue-mean and hue-difference handling.
 */
export function ciede2000(lab1: LabColor, lab2: LabColor): number {
  const { L: L1, a: a1, b: b1 } = lab1;
  const { L: L2, a: a2, b: b2 } = lab2;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const Cab = (C1 + C2) * 0.5;
  const Cab7 = Math.pow(Cab, 7);
  const G = 0.5 * (1 - Math.sqrt(Cab7 / (Cab7 + POW25_7)));

  const a1p = a1 * (1 + G);
  const a2p = a2 * (1 + G);
  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  let h1p = a1p === 0 && b1 === 0 ? 0 : Math.atan2(b1, a1p) * RAD2DEG;
  if (h1p < 0) h1p += 360;
  let h2p = a2p === 0 && b2 === 0 ? 0 : Math.atan2(b2, a2p) * RAD2DEG;
  if (h2p < 0) h2p += 360;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  const C1pC2p = C1p * C2p;

  let dhp = 0;
  if (C1pC2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1pC2p) * Math.sin((dhp * 0.5) * DEG2RAD);

  const Lp = (L1 + L2) * 0.5;
  const Cp = (C1p + C2p) * 0.5;

  let hp: number;
  if (C1pC2p === 0) {
    hp = h1p + h2p;
  } else if (Math.abs(h1p - h2p) <= 180) {
    hp = (h1p + h2p) * 0.5;
  } else if (h1p + h2p < 360) {
    hp = (h1p + h2p + 360) * 0.5;
  } else {
    hp = (h1p + h2p - 360) * 0.5;
  }

  const T = 1
    - 0.17 * Math.cos((hp - 30) * DEG2RAD)
    + 0.24 * Math.cos((2 * hp) * DEG2RAD)
    + 0.32 * Math.cos((3 * hp + 6) * DEG2RAD)
    - 0.20 * Math.cos((4 * hp - 63) * DEG2RAD);

  const Lp50Sq = (Lp - 50) * (Lp - 50);
  const SL = 1 + (0.015 * Lp50Sq) / Math.sqrt(20 + Lp50Sq);
  const SC = 1 + 0.045 * Cp;
  const SH = 1 + 0.015 * Cp * T;

  const Cp7 = Math.pow(Cp, 7);
  const RC = 2 * Math.sqrt(Cp7 / (Cp7 + POW25_7));
  const dTheta = 30 * Math.exp(-Math.pow((hp - 275) / 25, 2));
  const RT = -Math.sin(2 * dTheta * DEG2RAD) * RC;

  const termL = dLp / SL;
  const termC = dCp / SC;
  const termH = dHp / SH;

  return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
}

interface PreparedPalette {
  colors: CompiledBeadColor[];
  okL: Float64Array;
  okA: Float64Array;
  okB: Float64Array;
  labL: Float64Array;
  labA: Float64Array;
  labB: Float64Array;
  cache: Map<number, CompiledBeadColor>;
  topIdx: Int32Array;
  topDist: Float64Array;
}

const PREFILTER_K = 20;
const MAX_CACHE_SIZE = 65536;
const preparedCache = new WeakMap<CompiledBeadColor[], PreparedPalette>();

function preparePalette(palette: CompiledBeadColor[]): PreparedPalette {
  const cached = preparedCache.get(palette);
  if (cached && cached.colors.length === palette.length) return cached;

  const n = palette.length;
  const okL = new Float64Array(n);
  const okA = new Float64Array(n);
  const okB = new Float64Array(n);
  const labL = new Float64Array(n);
  const labA = new Float64Array(n);
  const labB = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const [r, g, b] = palette[i].rgb;
    const ok = rgbToOklab(r, g, b);
    okL[i] = ok.L;
    okA[i] = ok.a;
    okB[i] = ok.b;

    const lab = rgbToLab(r, g, b);
    labL[i] = lab.L;
    labA[i] = lab.a;
    labB[i] = lab.b;
  }

  const prepared: PreparedPalette = {
    colors: palette,
    okL,
    okA,
    okB,
    labL,
    labA,
    labB,
    cache: new Map(),
    topIdx: new Int32Array(PREFILTER_K),
    topDist: new Float64Array(PREFILTER_K),
  };
  preparedCache.set(palette, prepared);
  return prepared;
}

function matchWithPrepared(r: number, g: number, b: number, prepared: PreparedPalette): CompiledBeadColor {
  const rr = Math.max(0, Math.min(255, Math.round(r)));
  const gg = Math.max(0, Math.min(255, Math.round(g)));
  const bb = Math.max(0, Math.min(255, Math.round(b)));
  const key = (rr << 16) | (gg << 8) | bb;

  const hit = prepared.cache.get(key);
  if (hit) return hit;

  const { colors, okL, okA, okB, labL, labA, labB, topIdx, topDist } = prepared;
  const n = colors.length;
  const pixelLab = rgbToLab(rr, gg, bb);

  let bestMatch = colors[0];
  let bestDist = Infinity;

  if (n <= PREFILTER_K + 4) {
    for (let i = 0; i < n; i++) {
      const dist = ciede2000(pixelLab, { L: labL[i], a: labA[i], b: labB[i] });
      if (dist < bestDist) {
        bestDist = dist;
        bestMatch = colors[i];
      }
    }
  } else {
    // Stage 1: fast Oklab L2^2 Top-K prefilter
    const ok = rgbToOklab(rr, gg, bb);
    const pL = ok.L;
    const pA = ok.a;
    const pB = ok.b;

    let count = 0;
    let maxSlot = 0;
    let maxVal = -1;

    for (let i = 0; i < n; i++) {
      const dL = pL - okL[i];
      const dA = pA - okA[i];
      const dB = pB - okB[i];
      const d2 = dL * dL + dA * dA + dB * dB;

      if (count < PREFILTER_K) {
        topIdx[count] = i;
        topDist[count] = d2;
        if (d2 > maxVal) {
          maxVal = d2;
          maxSlot = count;
        }
        count++;
      } else if (d2 < maxVal) {
        topIdx[maxSlot] = i;
        topDist[maxSlot] = d2;
        // Recompute current worst slot among the K candidates
        maxVal = topDist[0];
        maxSlot = 0;
        for (let k = 1; k < PREFILTER_K; k++) {
          if (topDist[k] > maxVal) {
            maxVal = topDist[k];
            maxSlot = k;
          }
        }
      }
    }

    // Stage 2: exact CIEDE2000 refinement over Top-K Oklab candidates
    for (let k = 0; k < count; k++) {
      const idx = topIdx[k];
      const dist = ciede2000(pixelLab, { L: labL[idx], a: labA[idx], b: labB[idx] });
      if (dist < bestDist) {
        bestDist = dist;
        bestMatch = colors[idx];
      }
    }
  }

  if (prepared.cache.size >= MAX_CACHE_SIZE) {
    prepared.cache.clear();
  }
  prepared.cache.set(key, bestMatch);
  return bestMatch;
}

export function matchColor(pixel: DownscaledPixel, palette: CompiledBeadColor[]): CompiledBeadColor {
  if (palette.length === 0) throw new Error('Palette is empty');
  const prepared = preparePalette(palette);
  return matchWithPrepared(pixel.r, pixel.g, pixel.b, prepared);
}

export function matchColors(pixels: DownscaledPixel[], palette: CompiledBeadColor[]): CompiledBeadColor[] {
  if (palette.length === 0) throw new Error('Palette is empty');
  const prepared = preparePalette(palette);
  const out = new Array<CompiledBeadColor>(pixels.length);
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    out[i] = matchWithPrepared(p.r, p.g, p.b, prepared);
  }
  return out;
}
