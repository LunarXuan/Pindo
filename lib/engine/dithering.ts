import type { CompiledBeadColor, DitheringMode } from '@/lib/types/bead';
import type { DownscaledPixel } from './downscaler';
import { linearToSrgb, matchColor, matchColors, srgbToLinear } from './color-matcher';

export type { DitheringMode };

// 4x4 Bayer ordered dithering matrix normalized to [-0.5, +0.5)
const BAYER_4X4 = [
  [0 / 16 - 0.5, 8 / 16 - 0.5, 2 / 16 - 0.5, 10 / 16 - 0.5],
  [12 / 16 - 0.5, 4 / 16 - 0.5, 14 / 16 - 0.5, 6 / 16 - 0.5],
  [3 / 16 - 0.5, 11 / 16 - 0.5, 1 / 16 - 0.5, 9 / 16 - 0.5],
  [15 / 16 - 0.5, 7 / 16 - 0.5, 13 / 16 - 0.5, 5 / 16 - 0.5],
];

const MAX_LINEAR_ERROR = 0.85;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function diffuseErrorLinear<T>(
  pixels: DownscaledPixel[],
  width: number,
  height: number,
  kernel: 'floyd-steinberg' | 'atkinson',
  matchFn: (pixel: DownscaledPixel) => { rgb: [number, number, number]; value: T }
): T[] {
  const n = pixels.length;
  const buf = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    buf[o] = srgbToLinear(pixels[i].r);
    buf[o + 1] = srgbToLinear(pixels[i].g);
    buf[o + 2] = srgbToLinear(pixels[i].b);
  }

  const results = new Array<T>(n);

  const spread = (x: number, y: number, er: number, eg: number, eb: number, weight: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const targetIdx = y * width + x;
    if (pixels[targetIdx]?.empty) return;
    const o = targetIdx * 3;
    buf[o] = clamp(buf[o] + er * weight, -0.5, 1.5);
    buf[o + 1] = clamp(buf[o + 1] + eg * weight, -0.5, 1.5);
    buf[o + 2] = clamp(buf[o + 2] + eb * weight, -0.5, 1.5);
  };

  for (let y = 0; y < height; y++) {
    // Serpentine scan avoids directional worm artifacts
    const leftToRight = (y & 1) === 0;
    const xStart = leftToRight ? 0 : width - 1;
    const xEnd = leftToRight ? width : -1;
    const dx = leftToRight ? 1 : -1;

    for (let x = xStart; x !== xEnd; x += dx) {
      const i = y * width + x;
      if (pixels[i]?.empty) {
        results[i] = matchFn({ r: 0, g: 0, b: 0, empty: true }).value;
        continue;
      }
      const o = i * 3;
      const lr = clamp(buf[o], 0, 1);
      const lg = clamp(buf[o + 1], 0, 1);
      const lb = clamp(buf[o + 2], 0, 1);

      const matched = matchFn({
        r: linearToSrgb(lr),
        g: linearToSrgb(lg),
        b: linearToSrgb(lb),
      });
      results[i] = matched.value;

      const er = clamp(lr - srgbToLinear(matched.rgb[0]), -MAX_LINEAR_ERROR, MAX_LINEAR_ERROR);
      const eg = clamp(lg - srgbToLinear(matched.rgb[1]), -MAX_LINEAR_ERROR, MAX_LINEAR_ERROR);
      const eb = clamp(lb - srgbToLinear(matched.rgb[2]), -MAX_LINEAR_ERROR, MAX_LINEAR_ERROR);

      if (kernel === 'floyd-steinberg') {
        spread(x + dx, y, er, eg, eb, 7 / 16);
        spread(x - dx, y + 1, er, eg, eb, 3 / 16);
        spread(x, y + 1, er, eg, eb, 5 / 16);
        spread(x + dx, y + 1, er, eg, eb, 1 / 16);
      } else {
        // Atkinson diffuses 6/8 of quantization error for crisp highlights & shadows
        const w = 1 / 8;
        spread(x + dx, y, er, eg, eb, w);
        spread(x + 2 * dx, y, er, eg, eb, w);
        spread(x - dx, y + 1, er, eg, eb, w);
        spread(x, y + 1, er, eg, eb, w);
        spread(x + dx, y + 1, er, eg, eb, w);
        spread(x, y + 2, er, eg, eb, w);
      }
    }
  }

  return results;
}

function orderedBayer<T>(
  pixels: DownscaledPixel[],
  width: number,
  height: number,
  spreadSrgb: number,
  matchFn: (pixel: DownscaledPixel) => T
): T[] {
  const results = new Array<T>(pixels.length);
  for (let y = 0; y < height; y++) {
    const rowMatrix = BAYER_4X4[y & 3];
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const offset = rowMatrix[x & 3] * spreadSrgb;
      const p = pixels[i];
      if (p?.empty) {
        results[i] = matchFn(p);
        continue;
      }
      results[i] = matchFn({
        r: clamp(Math.round(p.r + offset), 0, 255),
        g: clamp(Math.round(p.g + offset), 0, 255),
        b: clamp(Math.round(p.b + offset), 0, 255),
      });
    }
  }
  return results;
}

/**
 * Single-pass dithering + perceptual palette matching.
 * Eliminates the duplicate matching pass previously needed when dithering returned raw RGBs.
 */
export function ditherAndMatch(
  pixels: DownscaledPixel[],
  width: number,
  height: number,
  mode: DitheringMode,
  palette: CompiledBeadColor[]
): CompiledBeadColor[] {
  if (mode === 'none') return matchColors(pixels, palette);
  if (mode === 'ordered') {
    // Adaptive perceptual spread based on palette density (wider for small palettes, subtle for 291-color sets)
    const spreadSrgb = clamp(180 / Math.cbrt(Math.max(2, palette.length)), 22, 160);
    return orderedBayer(pixels, width, height, spreadSrgb, p => matchColor(p, palette));
  }
  return diffuseErrorLinear(pixels, width, height, mode, p => {
    const c = matchColor(p, palette);
    return { rgb: c.rgb, value: c };
  });
}

/**
 * Legacy RGB-returning dithering API kept for compatibility.
 */
export function applyDithering(
  pixels: DownscaledPixel[],
  width: number,
  height: number,
  mode: DitheringMode,
  matchFn: (pixel: DownscaledPixel) => { r: number; g: number; b: number }
): DownscaledPixel[] {
  if (mode === 'none') return pixels;
  if (mode === 'ordered') {
    return orderedBayer(pixels, width, height, 40, matchFn);
  }
  return diffuseErrorLinear(pixels, width, height, mode, p => {
    const m = matchFn(p);
    return { rgb: [m.r, m.g, m.b], value: { r: m.r, g: m.g, b: m.b } };
  });
}
