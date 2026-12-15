import type { BeadCell, BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { matchColor } from './color-matcher';

export type PaletteFilterMode = 'none' | 'include' | 'exclude';

export function extractCodeSeries(code: string): string {
  return (code.trim().match(/^[^\d]+/)?.[0] || code.trim().charAt(0) || '').toUpperCase();
}

export function filterPaletteByRules(
  palette: CompiledBeadColor[],
  seriesMode: PaletteFilterMode,
  selectedSeries: Set<string>,
  colorMode: PaletteFilterMode,
  selectedColorCodes: Set<string>,
): CompiledBeadColor[] {
  let filtered = palette;

  if (seriesMode !== 'none' && selectedSeries.size > 0) {
    filtered = filtered.filter(color => {
      const inSeries = selectedSeries.has(extractCodeSeries(color.code));
      return seriesMode === 'include' ? inSeries : !inSeries;
    });
  }

  if (colorMode !== 'none' && selectedColorCodes.size > 0) {
    filtered = filtered.filter(color => {
      const inColors = selectedColorCodes.has(color.code.toUpperCase());
      return colorMode === 'include' ? inColors : !inColors;
    });
  }

  return filtered.length > 0 ? filtered : palette;
}

/**
 * Remap any bead cells whose color is excluded from `allowedPalette` to the nearest
 * perceptually matching color in `allowedPalette` (using CIEDE2000 + Oklab `matchColor`).
 */
export function remapPatternToPalette(
  pattern: BeadPattern,
  sourcePalette: CompiledBeadColor[],
  allowedPalette: CompiledBeadColor[],
): { pattern: BeadPattern; replacedColorCount: number } {
  if (allowedPalette.length === 0) return { pattern, replacedColorCount: 0 };
  const allowedIds = new Set(allowedPalette.map(c => c.id));
  const sourceMap = new Map(sourcePalette.map(c => [c.id, c]));
  const remapCache = new Map<string, string>();

  let anyCellChanged = false;
  for (const row of pattern.cells) {
    for (const cell of row) {
      if (cell.isEmpty || !cell.colorId) continue;
      if (allowedIds.has(cell.colorId)) continue;
      if (!remapCache.has(cell.colorId)) {
        const srcColor = sourceMap.get(cell.colorId);
        if (srcColor) {
          const nearest = matchColor(
            { r: srcColor.rgb[0], g: srcColor.rgb[1], b: srcColor.rgb[2] },
            allowedPalette,
          );
          remapCache.set(cell.colorId, nearest.id);
        }
      }
      if (remapCache.has(cell.colorId)) {
        anyCellChanged = true;
      }
    }
  }

  if (!anyCellChanged) {
    return { pattern, replacedColorCount: 0 };
  }

  const nextCells = pattern.cells.map(row =>
    row.map(cell => {
      if (cell.isEmpty || !cell.colorId || allowedIds.has(cell.colorId)) return cell;
      const mapped = remapCache.get(cell.colorId);
      return mapped ? { colorId: mapped } : cell;
    })
  );

  return {
    pattern: { ...pattern, cells: nextCells },
    replacedColorCount: remapCache.size,
  };
}

export function cellsEqual(a: BeadCell, b: BeadCell): boolean {
  const aEmpty = Boolean(a.isEmpty);
  const bEmpty = Boolean(b.isEmpty);
  if (aEmpty !== bEmpty) return false;
  if (aEmpty && bEmpty) return true;
  return a.colorId === b.colorId;
}

function cloneCells(cells: BeadCell[][]): BeadCell[][] {
  return cells.map(row => row.map(c => ({ ...c })));
}

/**
 * Paint a single cell with `targetColorId`. Returns the original `pattern` reference if unchanged.
 */
export function paintCell(
  pattern: BeadPattern,
  row: number,
  col: number,
  targetColorId: string,
): BeadPattern {
  if (!targetColorId) return pattern;
  if (row < 0 || row >= pattern.metadata.height || col < 0 || col >= pattern.metadata.width) {
    return pattern;
  }
  const current = pattern.cells[row][col];
  const nextCell: BeadCell = { colorId: targetColorId };
  if (cellsEqual(current, nextCell)) return pattern;

  const nextCells = cloneCells(pattern.cells);
  nextCells[row][col] = nextCell;
  return { ...pattern, cells: nextCells };
}

/**
 * Erase a single cell to an empty bead `{ colorId: '', isEmpty: true }`.
 * Returns the original `pattern` reference if already empty.
 */
export function eraseCell(
  pattern: BeadPattern,
  row: number,
  col: number,
): BeadPattern {
  if (row < 0 || row >= pattern.metadata.height || col < 0 || col >= pattern.metadata.width) {
    return pattern;
  }
  const current = pattern.cells[row][col];
  if (current.isEmpty) return pattern;

  const nextCells = cloneCells(pattern.cells);
  nextCells[row][col] = { colorId: '', isEmpty: true };
  return { ...pattern, cells: nextCells };
}

/**
 * 4-neighbor contiguous flood-fill from `(startRow, startCol)` replacing matching cells
 * (either matching colorId, or contiguous empty cells) with `targetCell`.
 */
export function floodFillRegion(
  pattern: BeadPattern,
  startRow: number,
  startCol: number,
  targetCell: BeadCell,
): BeadPattern {
  const { width, height } = pattern.metadata;
  if (startRow < 0 || startRow >= height || startCol < 0 || startCol >= width) {
    return pattern;
  }
  const seed = pattern.cells[startRow][startCol];
  if (cellsEqual(seed, targetCell)) return pattern;

  const nextCells = cloneCells(pattern.cells);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const startIdx = startRow * width + startCol;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;
  let changed = 0;

  const tryPush = (r: number, c: number) => {
    const idx = r * width + c;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (!cellsEqual(nextCells[r][c], seed)) return;
    queue[tail++] = idx;
  };

  while (head < tail) {
    const idx = queue[head++];
    const c = idx % width;
    const r = (idx - c) / width;
    nextCells[r][c] = { ...targetCell };
    changed++;

    if (c > 0) tryPush(r, c - 1);
    if (c + 1 < width) tryPush(r, c + 1);
    if (r > 0) tryPush(r - 1, c);
    if (r + 1 < height) tryPush(r + 1, c);
  }

  return changed > 0 ? { ...pattern, cells: nextCells } : pattern;
}

/**
 * Contiguous flood-erase: erases the entire 4-connected region sharing the clicked cell's color.
 * Ideal for clearing enclosed interior background holes with a single tap!
 */
export function floodEraseRegion(
  pattern: BeadPattern,
  startRow: number,
  startCol: number,
): BeadPattern {
  const { width, height } = pattern.metadata;
  if (startRow < 0 || startRow >= height || startCol < 0 || startCol >= width) {
    return pattern;
  }
  if (pattern.cells[startRow][startCol].isEmpty) return pattern;
  return floodFillRegion(pattern, startRow, startCol, { colorId: '', isEmpty: true });
}

/**
 * Replace all occurrences of the clicked cell's state across the entire pattern with `targetColorId`.
 */
export function replaceColorGlobally(
  pattern: BeadPattern,
  sampleRow: number,
  sampleCol: number,
  targetColorId: string,
): BeadPattern {
  if (!targetColorId) return pattern;
  const { width, height } = pattern.metadata;
  if (sampleRow < 0 || sampleRow >= height || sampleCol < 0 || sampleCol >= width) {
    return pattern;
  }
  const seed = pattern.cells[sampleRow][sampleCol];
  const replacement: BeadCell = { colorId: targetColorId };
  if (cellsEqual(seed, replacement)) return pattern;

  let changed = 0;
  const nextCells = pattern.cells.map(row =>
    row.map(cell => {
      if (cellsEqual(cell, seed)) {
        changed++;
        return { colorId: targetColorId };
      }
      return { ...cell };
    })
  );

  return changed > 0 ? { ...pattern, cells: nextCells } : pattern;
}
