import type { BeadCell, BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { matchColor, oklabDist, rgbToOklab } from './color-matcher';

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

/**
 * Pixel-Perfect stroke filter (classic Aseprite algorithm).
 * Removes redundant L-shaped orthogonal corner cells (`prev -> curr -> next` where
 * `prev` and `next` are diagonally adjacent) so freehand diagonal lines stay a crisp 1-bead wide.
 */
export function filterPixelPerfectPath(
  rawPath: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  if (rawPath.length === 0) return [];

  const pts: Array<[number, number]> = [];
  for (const [r, c] of rawPath) {
    const prev = pts[pts.length - 1];
    if (!prev || prev[0] !== r || prev[1] !== c) {
      pts.push([r, c]);
    }
  }
  if (pts.length < 3) return pts;

  const result: Array<[number, number]> = [pts[0]];
  let i = 1;
  while (i < pts.length - 1) {
    const prev = result[result.length - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const prevCurrOrthogonal =
      Math.abs(prev[0] - curr[0]) + Math.abs(prev[1] - curr[1]) === 1;
    const currNextOrthogonal =
      Math.abs(curr[0] - next[0]) + Math.abs(curr[1] - next[1]) === 1;
    const prevNextDiagonal =
      Math.abs(prev[0] - next[0]) === 1 && Math.abs(prev[1] - next[1]) === 1;

    if (prevCurrOrthogonal && currNextOrthogonal && prevNextDiagonal) {
      result.push(next);
      i += 2;
    } else {
      result.push(curr);
      i += 1;
    }
  }

  if (i === pts.length - 1) {
    result.push(pts[pts.length - 1]);
  }
  return result;
}

/**
 * Paint a batch of coordinates onto `basePattern` in a single copy pass.
 * Used by Pixel-Perfect strokes so pruned L-corner cells revert cleanly to their pre-stroke color.
 */
export function paintCellsBatch(
  basePattern: BeadPattern,
  coords: ReadonlyArray<readonly [number, number]>,
  targetColorId: string,
): BeadPattern {
  if (!targetColorId || coords.length === 0) return basePattern;
  const { width, height } = basePattern.metadata;
  const target: BeadCell = { colorId: targetColorId };

  let nextCells: BeadCell[][] | null = null;
  for (const [r, c] of coords) {
    if (r < 0 || r >= height || c < 0 || c >= width) continue;
    const current = (nextCells ?? basePattern.cells)[r][c];
    if (cellsEqual(current, target)) continue;
    if (!nextCells) {
      nextCells = basePattern.cells.slice();
    }
    if (nextCells[r] === basePattern.cells[r]) {
      nextCells[r] = basePattern.cells[r].slice();
    }
    nextCells[r][c] = { colorId: targetColorId };
  }

  return nextCells ? { ...basePattern, cells: nextCells } : basePattern;
}

/**
 * Batch-replace every non-empty cell matching `fromColorId` with either another bead color
 * or an empty (transparent) cell. Returns the original pattern reference when nothing changes.
 */
export function replaceColorById(
  pattern: BeadPattern,
  fromColorId: string,
  replacement: { colorId: string; isEmpty?: boolean },
): { pattern: BeadPattern; replacedCount: number } {
  if (!fromColorId) return { pattern, replacedCount: 0 };
  const targetCell: BeadCell = replacement.isEmpty
    ? { colorId: '', isEmpty: true }
    : { colorId: replacement.colorId };

  if (!targetCell.isEmpty && !targetCell.colorId) {
    return { pattern, replacedCount: 0 };
  }
  if (!targetCell.isEmpty && targetCell.colorId === fromColorId) {
    return { pattern, replacedCount: 0 };
  }

  let replacedCount = 0;
  let nextCells: BeadCell[][] | null = null;

  for (let r = 0; r < pattern.metadata.height; r++) {
    const row = pattern.cells[r];
    for (let c = 0; c < pattern.metadata.width; c++) {
      const cell = row[c];
      if (cell.isEmpty || cell.colorId !== fromColorId) continue;
      if (!nextCells) nextCells = pattern.cells.slice();
      if (nextCells[r] === row) nextCells[r] = row.slice();
      nextCells[r][c] = targetCell.isEmpty ? { colorId: '', isEmpty: true } : { colorId: targetCell.colorId };
      replacedCount++;
    }
  }

  return nextCells
    ? { pattern: { ...pattern, cells: nextCells }, replacedCount }
    : { pattern, replacedCount: 0 };
}

/**
 * Return up to `limit` perceptually closest bead colors to `sourceColor` from `candidates`,
 * excluding `sourceColor` itself (ordered by Oklab distance).
 */
export function findNearestColors(
  sourceColor: CompiledBeadColor,
  candidates: CompiledBeadColor[],
  limit: number = 6,
): CompiledBeadColor[] {
  const srcLab = rgbToOklab(sourceColor.rgb[0], sourceColor.rgb[1], sourceColor.rgb[2]);
  return candidates
    .filter(c => c.id !== sourceColor.id)
    .map(c => ({
      color: c,
      dist: oklabDist(srcLab, rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2])),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, Math.max(0, limit))
    .map(item => item.color);
}

export type EditorShortcutTool = 'pan' | 'brush' | 'fill' | 'eraser' | 'eyedropper';

const SHORTCUT_CODE_MAP: Readonly<Record<string, EditorShortcutTool>> = {
  KeyH: 'pan',
  Digit1: 'pan',
  Numpad1: 'pan',
  KeyB: 'brush',
  Digit2: 'brush',
  Numpad2: 'brush',
  KeyG: 'fill',
  Digit3: 'fill',
  Numpad3: 'fill',
  KeyE: 'eraser',
  Digit4: 'eraser',
  Numpad4: 'eraser',
  KeyI: 'eyedropper',
  Digit5: 'eyedropper',
  Numpad5: 'eyedropper',
};

/**
 * Map a physical KeyboardEvent (`code`) to an editor tool for desktop dual-track shortcuts:
 * - Industry-standard letter keys: H (pan), B (brush), G (fill), E (eraser), I (eyedropper)
 * - Toolbar-order digit keys: 1..5 (and Numpad1..5)
 * Uses physical `code` so shortcuts keep working even when Chinese IME is active.
 */
export function resolveEditorShortcutTool(event: {
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): EditorShortcutTool | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (!event.code) return null;
  return SHORTCUT_CODE_MAP[event.code] ?? null;
}
