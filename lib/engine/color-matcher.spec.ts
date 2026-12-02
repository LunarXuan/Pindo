import { describe, expect, it } from 'vitest';
import type { CompiledBeadColor } from '@/lib/types/bead';
import mardPalette from '@/lib/data/palettes/mard.json';
import {
  ciede2000,
  matchColor,
  matchColors,
  oklabToRgb,
  rgbToLab,
  rgbToOklab,
} from './color-matcher';

const mard = mardPalette as CompiledBeadColor[];

describe('color-matcher', () => {
  it('round-trips sRGB <-> Oklab accurately', () => {
    const samples: [number, number, number][] = [
      [0, 0, 0],
      [255, 255, 255],
      [128, 128, 128],
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [250, 245, 205],
      [42, 137, 211],
      [193, 88, 152],
    ];
    for (const [r, g, b] of samples) {
      const ok = rgbToOklab(r, g, b);
      const [rr, gg, bb] = oklabToRgb(ok.L, ok.a, ok.b);
      expect(Math.abs(rr - r)).toBeLessThanOrEqual(1);
      expect(Math.abs(gg - g)).toBeLessThanOrEqual(1);
      expect(Math.abs(bb - b)).toBeLessThanOrEqual(1);
    }
  });

  it('matches Sharma 2005 CIEDE2000 reference values including zero-chroma pairs', () => {
    // Pair 1 from Sharma, Wu, Dalal (2005) Table 1
    const d1 = ciede2000({ L: 50.0, a: 2.6772, b: -79.7751 }, { L: 50.0, a: 0.0, b: -82.7485 });
    expect(d1).toBeCloseTo(2.0425, 3);

    // Pair 18 (zero-chroma C1p * C2p === 0 edge case from Sharma Table 1)
    const dZero = ciede2000({ L: 50.0, a: 0.0, b: 0.0 }, { L: 50.0, a: -1.0, b: 2.0 });
    expect(Number.isFinite(dZero)).toBe(true);
    expect(dZero).toBeGreaterThan(2.0);
    expect(dZero).toBeLessThan(3.0);

    // Identical neutrals -> exact 0
    expect(ciede2000({ L: 50, a: 0, b: 0 }, { L: 50, a: 0, b: 0 })).toBe(0);
  });

  it('maps every MARD palette RGB to an exact RGB match', () => {
    for (const color of mard) {
      const matched = matchColor({ r: color.rgb[0], g: color.rgb[1], b: color.rgb[2] }, mard);
      expect(matched.rgb).toEqual(color.rgb);
    }
  });

  it('agrees >= 99.5% with brute-force CIEDE2000 across the RGB cube on 291 MARD colors', () => {
    const bruteForce = (r: number, g: number, b: number): CompiledBeadColor => {
      const target = rgbToLab(r, g, b);
      let best = mard[0];
      let bestD = Infinity;
      for (const c of mard) {
        const d = ciede2000(target, rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]));
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      return best;
    };

    const grid: { r: number; g: number; b: number }[] = [];
    for (let r = 0; r <= 255; r += 32) {
      for (let g = 0; g <= 255; g += 32) {
        for (let b = 0; b <= 255; b += 32) {
          grid.push({ r: Math.min(255, r), g: Math.min(255, g), b: Math.min(255, b) });
        }
      }
    }

    const fastResults = matchColors(grid, mard);
    let matches = 0;
    for (let i = 0; i < grid.length; i++) {
      const bf = bruteForce(grid[i].r, grid[i].g, grid[i].b);
      if (fastResults[i].id === bf.id) matches++;
    }

    const agreement = matches / grid.length;
    expect(agreement).toBeGreaterThanOrEqual(0.995);
  });
});
