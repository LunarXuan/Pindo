import { describe, expect, it } from 'vitest';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { applyPatternOutline } from './pattern-outline';

const PALETTE: CompiledBeadColor[] = [
  { id: 'w', brand: 'mard', code: 'H01', name: 'White', hex: '#FFFFFF', rgb: [255, 255, 255], lab: [100, 0, 0], source: '', license: '' },
  { id: 'k', brand: 'mard', code: 'H07', name: 'Black', hex: '#121214', rgb: [18, 18, 20], lab: [6, 0, -1], source: '', license: '' },
  { id: 'pink', brand: 'mard', code: 'A05', name: 'Pink', hex: '#F472B6', rgb: [244, 114, 182], lab: [67, 56, -12], source: '', license: '' },
  { id: 'fringe1', brand: 'mard', code: 'M08', name: 'GrayPink', hex: '#A08090', rgb: [160, 128, 144], lab: [57, 15, -4], source: '', license: '' },
  { id: 'fringe2', brand: 'mard', code: 'M09', name: 'GrayWarm', hex: '#988288', rgb: [152, 130, 136], lab: [56, 10, -1], source: '', license: '' },
  { id: 'dark_rose', brand: 'mard', code: 'F11', name: 'DarkRose', hex: '#581C32', rgb: [88, 28, 50], lab: [22, 30, 0], source: '', license: '' },
  { id: 'dark_navy', brand: 'mard', code: 'C18', name: 'DarkNavy', hex: '#182848', rgb: [24, 40, 72], lab: [16, 4, -22], source: '', license: '' },
];

function makeGrid(rows: string[][]): BeadPattern {
  return {
    version: 1,
    metadata: {
      brand: 'mard',
      width: rows[0].length,
      height: rows.length,
      dithering: 'none',
      background: 'transparent',
      createdAt: '',
    },
    cells: rows.map(r =>
      r.map(code => (code === '.' ? { colorId: '', isEmpty: true } : { colorId: code }))
    ),
  };
}

describe('pattern-outline', () => {
  it('inset mode consolidates noisy outer fringe colors into a single clean black outline while preserving interior', () => {
    const p = makeGrid([
      ['.', '.', '.', '.', '.'],
      ['.', 'fringe1', 'fringe2', 'fringe1', '.'],
      ['.', 'fringe2', 'pink', 'fringe2', '.'],
      ['.', 'fringe1', 'fringe2', 'fringe1', '.'],
      ['.', '.', '.', '.', '.'],
    ]);

    const out = applyPatternOutline(p, PALETTE, { mode: 'inset', colorStrategy: 'black' });
    // Outer empty ring stays empty
    expect(out.cells[0][0].isEmpty).toBe(true);
    // Noisy fringe1 & fringe2 ring is unified to 'k' (Black H07)
    expect(out.cells[1][1].colorId).toBe('k');
    expect(out.cells[1][2].colorId).toBe('k');
    expect(out.cells[2][1].colorId).toBe('k');
    // Interior pink center stays untouched
    expect(out.cells[2][2].colorId).toBe('pink');
  });

  it('outset mode adds a pixel-perfect 4-connected outer border (no sharp diagonal corner block) and pads border-touching subjects', () => {
    // 2x2 grid where pink bead touches top & left borders while right/bottom are empty -> pads top & left to 3x3!
    const borderTouching = makeGrid([
      ['pink', '.'],
      ['.', '.'],
    ]);
    const out = applyPatternOutline(borderTouching, PALETTE, { mode: 'outset', colorStrategy: 'white' });
    expect(out.metadata.width).toBe(3);
    expect(out.metadata.height).toBe(3);
    // Shifted subject at (1,1) is still pink
    expect(out.cells[1][1].colorId).toBe('pink');
    // 4 orthogonal neighbors become white 'w'
    expect(out.cells[0][1].colorId).toBe('w');
    expect(out.cells[2][1].colorId).toBe('w');
    expect(out.cells[1][0].colorId).toBe('w');
    expect(out.cells[1][2].colorId).toBe('w');
    // 4 diagonal corners stay empty (rounded pixel-art corner, no blocky square!)
    expect(out.cells[0][0].isEmpty).toBe(true);
    expect(out.cells[2][2].isEmpty).toBe(true);
  });

  it('auto color strategy picks a harmonious dark shade matching the subject hue family (e.g. dark_rose for pink subject)', () => {
    const pinkSprite = makeGrid([
      ['.', '.', '.', '.', '.'],
      ['.', 'pink', 'pink', 'pink', '.'],
      ['.', 'pink', 'pink', 'pink', '.'],
      ['.', 'pink', 'pink', 'pink', '.'],
      ['.', '.', '.', '.', '.'],
    ]);
    const out = applyPatternOutline(pinkSprite, PALETTE, { mode: 'inset', colorStrategy: 'auto' });
    // Should choose dark_rose ('F11') rather than cold dark_navy ('C18')
    expect(out.cells[1][2].colorId).toBe('dark_rose');
  });

  it('still outlines the subject cleanly even when solid background removal is OFF', () => {
    const solidWhiteBg = makeGrid([
      ['w', 'w', 'w', 'w', 'w'],
      ['w', 'fringe1', 'pink', 'fringe2', 'w'],
      ['w', 'pink', 'pink', 'pink', 'w'],
      ['w', 'fringe2', 'pink', 'fringe1', 'w'],
      ['w', 'w', 'w', 'w', 'w'],
    ]);
    const out = applyPatternOutline(solidWhiteBg, PALETTE, { mode: 'inset', colorStrategy: 'black' });
    // Solid white background stays white 'w' (not erased)
    expect(out.cells[0][0].colorId).toBe('w');
    expect(out.cells[0][0].isEmpty).toBeFalsy();
    // Subject outer ring becomes black 'k'
    expect(out.cells[1][1].colorId).toBe('k');
    expect(out.cells[1][2].colorId).toBe('k');
    // Interior center stays pink
    expect(out.cells[2][2].colorId).toBe('pink');
  });
});
