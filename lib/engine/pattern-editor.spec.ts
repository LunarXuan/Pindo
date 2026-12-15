import { describe, expect, it } from 'vitest';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import {
  eraseCell,
  filterPaletteByRules,
  floodEraseRegion,
  floodFillRegion,
  paintCell,
  remapPatternToPalette,
  replaceColorGlobally,
} from './pattern-editor';

function makePattern(grid: string[][]): BeadPattern {
  return {
    version: 1,
    metadata: {
      brand: 'mard',
      width: grid[0].length,
      height: grid.length,
      dithering: 'none',
      background: 'white',
      createdAt: '',
    },
    cells: grid.map(row =>
      row.map(code => (code === '.' ? { colorId: '', isEmpty: true } : { colorId: code }))
    ),
  };
}

function dumpPattern(p: BeadPattern): string[] {
  return p.cells.map(row => row.map(c => (c.isEmpty ? '.' : c.colorId)).join(''));
}

describe('pattern-editor', () => {
  it('paints and erases individual cells and returns same reference on no-op', () => {
    const p0 = makePattern([
      ['A', 'A'],
      ['A', 'B'],
    ]);
    // No-op paint returns identical reference (prevents duplicate undo entries)
    expect(paintCell(p0, 0, 0, 'A')).toBe(p0);

    const p1 = paintCell(p0, 0, 1, 'C');
    expect(dumpPattern(p1)).toEqual(['AC', 'AB']);

    const p2 = eraseCell(p1, 1, 1);
    expect(dumpPattern(p2)).toEqual(['AC', 'A.']);
    expect(eraseCell(p2, 1, 1)).toBe(p2);
  });

  it('flood-fills and flood-erases 4-connected regions without crossing outlines', () => {
    const p0 = makePattern([
      ['W', 'K', 'W'],
      ['K', 'W', 'K'],
      ['W', 'K', 'W'],
    ]);
    // Flood-erase center enclosed white cell -> only center becomes empty '.'
    const erasedCenter = floodEraseRegion(p0, 1, 1);
    expect(dumpPattern(erasedCenter)).toEqual(['WKW', 'K.K', 'WKW']);

    // Flood-fill empty center with Red 'R'
    const filledCenter = floodFillRegion(erasedCenter, 1, 1, { colorId: 'R' });
    expect(dumpPattern(filledCenter)).toEqual(['WKW', 'KRK', 'WKW']);
  });

  it('replaces all matching beads globally across disconnected regions', () => {
    const p0 = makePattern([
      ['A', 'B', 'A'],
      ['B', 'A', 'B'],
    ]);
    const replaced = replaceColorGlobally(p0, 0, 0, 'Z');
    expect(dumpPattern(replaced)).toEqual(['ZBZ', 'BZB']);
  });

  it('filters palette by series/codes and remaps excluded pattern colors to nearest available', () => {
    const pal: CompiledBeadColor[] = [
      { id: 'a1', brand: 'mard', code: 'A01', name: 'Red1', hex: '#E02020', rgb: [224, 32, 32], lab: [50, 68, 48], source: '', license: '' },
      { id: 'b1', brand: 'mard', code: 'B01', name: 'Red2', hex: '#D82828', rgb: [216, 40, 40], lab: [49, 64, 44], source: '', license: '' },
      { id: 'c1', brand: 'mard', code: 'C01', name: 'Blue', hex: '#2060E0', rgb: [32, 96, 224], lab: [43, 22, -68], source: '', license: '' },
    ];
    // Exclude series 'A' -> allowed has B01 and C01
    const allowed = filterPaletteByRules(pal, 'exclude', new Set(['A']), 'none', new Set());
    expect(allowed.map(c => c.code)).toEqual(['B01', 'C01']);

    const p0 = makePattern([
      ['a1', 'c1'],
      ['.', 'a1'],
    ]);
    const { pattern: remapped, replacedColorCount } = remapPatternToPalette(p0, pal, allowed);
    expect(replacedColorCount).toBe(1);
    // 'a1' (Red1) remaps to 'b1' (Red2), while empty '.' and 'c1' (Blue) stay untouched
    expect(dumpPattern(remapped)).toEqual(['b1c1', '.b1']);
  });
});
