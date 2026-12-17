import { describe, expect, it } from 'vitest';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import {
  eraseCell,
  filterPaletteByRules,
  filterPixelPerfectPath,
  findNearestColors,
  floodEraseRegion,
  floodFillRegion,
  paintCell,
  paintCellsBatch,
  remapPatternToPalette,
  replaceColorById,
  replaceColorGlobally,
  resolveEditorShortcutTool,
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

  it('prunes redundant L-corners in Pixel-Perfect strokes while preserving straight lines and U-turns', () => {
    // Classic staircase diagonal -> clean 1px diagonal without fat corners
    expect(
      filterPixelPerfectPath([
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 2],
        [2, 2],
      ]),
    ).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);

    // Straight horizontal line stays intact
    expect(
      filterPixelPerfectPath([
        [1, 0],
        [1, 1],
        [1, 2],
        [1, 3],
      ]),
    ).toEqual([
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
    ]);

    // Single dot & consecutive duplicates collapse cleanly
    expect(filterPixelPerfectPath([[2, 2], [2, 2]])).toEqual([[2, 2]]);

    // U-turn back to start is preserved
    expect(filterPixelPerfectPath([[0, 0], [0, 1], [0, 0]])).toEqual([[0, 0], [0, 1], [0, 0]]);
  });

  it('paints Pixel-Perfect batches cleanly from pre-stroke base so pruned corners stay original color', () => {
    const base = makePattern([
      ['G', 'G', 'G'],
      ['G', 'G', 'G'],
      ['G', 'G', 'G'],
    ]);
    const clean = filterPixelPerfectPath([
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
      [2, 2],
    ]);
    const painted = paintCellsBatch(base, clean, 'K');
    expect(dumpPattern(painted)).toEqual(['KGG', 'GKG', 'GGK']);
    // Original base remains untouched for undo safety
    expect(dumpPattern(base)).toEqual(['GGG', 'GGG', 'GGG']);
  });

  it('batch-replaces a color by ID into another color or empty cells with exact counts', () => {
    const p0 = makePattern([
      ['A', 'B', '.'],
      ['A', 'C', 'A'],
    ]);

    // Same-color no-op returns identical reference
    const noop = replaceColorById(p0, 'A', { colorId: 'A' });
    expect(noop.replacedCount).toBe(0);
    expect(noop.pattern).toBe(p0);

    // Replace A -> D (3 beads) while keeping empty '.' untouched
    const toD = replaceColorById(p0, 'A', { colorId: 'D' });
    expect(toD.replacedCount).toBe(3);
    expect(dumpPattern(toD.pattern)).toEqual(['DB.', 'DCD']);

    // Replace D -> empty (transparent)
    const toEmpty = replaceColorById(toD.pattern, 'D', { colorId: '', isEmpty: true });
    expect(toEmpty.replacedCount).toBe(3);
    expect(dumpPattern(toEmpty.pattern)).toEqual(['.B.', '.C.']);
  });

  it('recommends perceptually nearest bead colors excluding the source color itself', () => {
    const pal: CompiledBeadColor[] = [
      { id: 'r1', brand: 'mard', code: 'F01', name: 'Red1', hex: '#E02020', rgb: [224, 32, 32], lab: [50, 68, 48], source: '', license: '' },
      { id: 'r2', brand: 'mard', code: 'F02', name: 'Red2', hex: '#D82A2A', rgb: [216, 42, 42], lab: [50, 64, 44], source: '', license: '' },
      { id: 'o1', brand: 'mard', code: 'G01', name: 'Orange', hex: '#F08020', rgb: [240, 128, 32], lab: [66, 36, 62], source: '', license: '' },
      { id: 'b1', brand: 'mard', code: 'C01', name: 'Blue', hex: '#2060E0', rgb: [32, 96, 224], lab: [43, 22, -68], source: '', license: '' },
    ];
    const nearest = findNearestColors(pal[0], pal, 2);
    expect(nearest.map(c => c.id)).toEqual(['r2', 'o1']);
  });

  it('resolves desktop dual-track letter + digit shortcuts and ignores modifier combos', () => {
    expect(resolveEditorShortcutTool({ code: 'KeyH' })).toBe('pan');
    expect(resolveEditorShortcutTool({ code: 'Digit1' })).toBe('pan');
    expect(resolveEditorShortcutTool({ code: 'Numpad1' })).toBe('pan');

    expect(resolveEditorShortcutTool({ code: 'KeyB' })).toBe('brush');
    expect(resolveEditorShortcutTool({ code: 'Digit2' })).toBe('brush');

    expect(resolveEditorShortcutTool({ code: 'KeyG' })).toBe('fill');
    expect(resolveEditorShortcutTool({ code: 'Digit3' })).toBe('fill');

    expect(resolveEditorShortcutTool({ code: 'KeyE' })).toBe('eraser');
    expect(resolveEditorShortcutTool({ code: 'Digit4' })).toBe('eraser');

    expect(resolveEditorShortcutTool({ code: 'KeyI' })).toBe('eyedropper');
    expect(resolveEditorShortcutTool({ code: 'Digit5' })).toBe('eyedropper');

    // Modifiers or unrelated keys must not trigger tool switching
    expect(resolveEditorShortcutTool({ code: 'KeyB', ctrlKey: true })).toBeNull();
    expect(resolveEditorShortcutTool({ code: 'KeyG', metaKey: true })).toBeNull();
    expect(resolveEditorShortcutTool({ code: 'Digit2', altKey: true })).toBeNull();
    expect(resolveEditorShortcutTool({ code: 'KeyE', shiftKey: true })).toBeNull();
    expect(resolveEditorShortcutTool({ code: 'KeyQ' })).toBeNull();
  });
});
