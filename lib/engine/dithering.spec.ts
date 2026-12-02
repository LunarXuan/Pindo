import { describe, expect, it } from 'vitest';
import type { CompiledBeadColor } from '@/lib/types/bead';
import { srgbToLinear } from './color-matcher';
import { ditherAndMatch } from './dithering';

function bead(id: string, rgb: [number, number, number]): CompiledBeadColor {
  return {
    id,
    brand: 'perler',
    code: id.toUpperCase(),
    name: id,
    hex: '#000000',
    rgb,
    lab: [0, 0, 0],
    source: 'test',
    license: 'test',
  };
}

const bwPalette = [bead('black', [0, 0, 0]), bead('white', [255, 255, 255])];

describe('dithering', () => {
  it('reproduces linear mid-gray accurately via Floyd-Steinberg linear error diffusion', () => {
    // sRGB 186 is ~50% linear light (0.491); linear-space diffusion should produce ~50% white beads
    const w = 16;
    const h = 16;
    const pixels = Array.from({ length: w * h }, () => ({ r: 186, g: 186, b: 186 }));
    const out = ditherAndMatch(pixels, w, h, 'floyd-steinberg', bwPalette);
    const whiteRatio = out.filter(c => c.id === 'white').length / out.length;
    const targetLinear = srgbToLinear(186);

    expect(Math.abs(whiteRatio - targetLinear)).toBeLessThan(0.08);
  });

  it('produces crisp stippling with Atkinson dithering', () => {
    const w = 16;
    const h = 16;
    const pixels = Array.from({ length: w * h }, () => ({ r: 186, g: 186, b: 186 }));
    const out = ditherAndMatch(pixels, w, h, 'atkinson', bwPalette);
    const whiteCount = out.filter(c => c.id === 'white').length;

    expect(whiteCount).toBeGreaterThan(20);
    expect(whiteCount).toBeLessThan(w * h - 20);
  });

  it('applies real 4x4 Bayer ordered dithering instead of a no-op stub', () => {
    const w = 12;
    const h = 12;
    // Slightly above 50% linear luminance so ordered Bayer creates a real pattern
    const pixels = Array.from({ length: w * h }, () => ({ r: 186, g: 186, b: 186 }));
    const noneOut = ditherAndMatch(pixels, w, h, 'none', bwPalette);
    const orderedOut = ditherAndMatch(pixels, w, h, 'ordered', bwPalette);

    const noneUnique = new Set(noneOut.map(c => c.id)).size;
    const orderedUnique = new Set(orderedOut.map(c => c.id)).size;

    expect(noneUnique).toBe(1);
    expect(orderedUnique).toBe(2);
  });
});
