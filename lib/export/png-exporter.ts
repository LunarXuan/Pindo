import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import {
  computeRulerSize,
  drawCoordinateRulers,
  drawExportHeaderBar,
  drawMajorSubGridLines,
  getGridLineMetrics,
} from '@/lib/export/grid-guide';

const ROWS_PER_CHUNK = 8;
const MAX_CANVAS_DIM = 16384;
const MAX_CANVAS_PIXELS = 268435456; // 256M
const BORDER_COLOR = '#6870B8'; // blue-purple border

function yieldFrame(): Promise<void> {
  return new Promise(r => requestAnimationFrame(() => r()));
}

export async function renderPatternToCanvas(
  pattern: BeadPattern,
  palette: CompiledBeadColor[],
  cellSize: number = 20,
  showGrid: boolean = true,
  showCodes: boolean = false,
  onProgress?: (pct: number) => void,
  showRuler: boolean = true,
  title?: string,
  highlightedColorIds?: ReadonlySet<string>,
): Promise<HTMLCanvasElement> {
  const { width, height } = pattern.metadata;
  const extraWidthCells = showRuler ? 3 : 1;
  const extraHeightCells = showRuler ? 5 : 3;
  // Clamp cellSize to stay within browser canvas limits (accounting for header, rulers & border)
  const maxByDim = Math.floor(
    MAX_CANVAS_DIM / Math.max(width + extraWidthCells, height + extraHeightCells),
  );
  const maxByPixels = Math.floor(
    Math.sqrt(MAX_CANVAS_PIXELS / ((width + extraWidthCells) * (height + extraHeightCells))),
  );
  cellSize = Math.max(4, Math.min(cellSize, maxByDim, maxByPixels));

  const colorMap = new Map(palette.map(c => [c.id, c]));

  // Collect used colors & active bead count for header + legend
  const allUsedColors = getUsedColorUsage(pattern, colorMap);
  const hasHighlight = Boolean(highlightedColorIds && highlightedColorIds.size > 0);
  const activeHighlightedColors = hasHighlight
    ? allUsedColors.filter(item => highlightedColorIds!.has(item.color.id))
    : allUsedColors;
  const effectiveHighlight = hasHighlight && activeHighlightedColors.length > 0;
  const legendColors = effectiveHighlight ? activeHighlightedColors : allUsedColors;
  const totalBeadCount = legendColors.reduce((sum, item) => sum + item.count, 0);
  const highlightLabel = effectiveHighlight
    ? activeHighlightedColors.length === 1
      ? `高亮${activeHighlightedColors[0].color.code}`
      : `高亮${activeHighlightedColors.length}色`
    : undefined;

  // Layout dimensions
  const headerH = Math.max(44, Math.round(cellSize * 1.18));
  const borderW = Math.max(2, Math.round(cellSize * 0.35));
  const rulerSize = showRuler ? computeRulerSize(cellSize, Math.max(width, height)) : 0;
  const gridW = width * cellSize;
  const gridH = height * cellSize;
  const frameW = gridW + rulerSize * 2;
  const frameH = gridH + rulerSize * 2;
  const totalW = frameW + borderW * 2;
  const legendLayout = getLegendLayout(legendColors, totalW, borderW, cellSize);
  const legendH = legendColors.length > 0 ? legendLayout.height : 0;
  const totalH = headerH + frameH + borderW * 2 + legendH;

  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d')!;

  // Fill background white
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, totalW, totalH);

  // Top title + summary bar (e.g. "xxx 104×104 25色 7716颗" or "xxx-01 35×35 高亮A01 85颗")
  drawExportHeaderBar(ctx, {
    totalW,
    borderW,
    headerH,
    cellSize,
    title,
    width,
    height,
    colorCount: legendColors.length,
    beadCount: totalBeadCount,
    highlightLabel,
  });

  const font = `${Math.max(8, cellSize * 0.35)}px monospace`;
  const ox = borderW + rulerSize;
  const oy = headerH + borderW + rulerSize;
  const gridMetrics = getGridLineMetrics(cellSize);

  // Draw four-sided coordinate rulers before cells so grid frame overlaps crisply
  if (showRuler && rulerSize > 0) {
    drawCoordinateRulers(ctx, {
      ox,
      oy,
      width,
      height,
      cellSize,
      rulerSize,
    });
  }

  // Draw cells
  for (let y0 = 0; y0 < height; y0 += ROWS_PER_CHUNK) {
    const yEnd = Math.min(y0 + ROWS_PER_CHUNK, height);
    for (let y = y0; y < yEnd; y++) {
      for (let x = 0; x < width; x++) {
        const cell = pattern.cells[y][x];
        const px = ox + x * cellSize, py = oy + y * cellSize;
        if (cell.isEmpty) {
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(px, py, cellSize, cellSize);
          if (effectiveHighlight) {
            ctx.fillStyle = 'rgba(10, 14, 22, 0.35)';
            ctx.fillRect(px, py, cellSize, cellSize);
          }
          if (showGrid) {
            ctx.strokeStyle = 'rgba(15,23,42,0.12)';
            ctx.lineWidth = gridMetrics.cellLineWidth;
            ctx.strokeRect(px, py, cellSize, cellSize);
          }
          continue;
        }
        const color = colorMap.get(cell.colorId);
        const isHighlighted = !effectiveHighlight || highlightedColorIds!.has(cell.colorId);
        ctx.fillStyle = color?.hex ?? '#FF00FF';
        ctx.fillRect(px, py, cellSize, cellSize);
        if (!isHighlighted) {
          ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
          ctx.fillRect(px, py, cellSize, cellSize);
        }
        if (showGrid) {
          ctx.strokeStyle = isHighlighted ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.14)';
          ctx.lineWidth = gridMetrics.cellLineWidth;
          ctx.strokeRect(px, py, cellSize, cellSize);
        }
        if (effectiveHighlight && isHighlighted) {
          const inset = Math.max(1, Math.round(cellSize * 0.04));
          ctx.strokeStyle = 'rgba(255,255,255,0.92)';
          ctx.lineWidth = Math.max(1.5, cellSize * 0.06);
          ctx.strokeRect(px + inset, py + inset, cellSize - inset * 2, cellSize - inset * 2);
        }
        if (showCodes && color && cellSize >= 16) {
          ctx.fillStyle = isHighlighted
            ? (luminance(color.rgb) > 0.5 ? '#000' : '#FFF')
            : 'rgba(255,255,255,0.25)';
          ctx.font = font;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(color.code, px + cellSize / 2, py + cellSize / 2);
        }
      }
    }
    onProgress?.(Math.round(yEnd / height * 90));
    if (y0 + ROWS_PER_CHUNK < height) await yieldFrame();
  }

  // Tiered divider lines: subtle bold every 5 cells, heavy bold every 10 cells, plus crisp grid frame
  if (showGrid) {
    drawMajorSubGridLines(ctx, {
      ox,
      oy,
      width,
      height,
      cellSize,
    });
  }

  // Blue-purple outer border wrapping grid + coordinate rulers
  ctx.strokeStyle = BORDER_COLOR;
  ctx.lineWidth = borderW;
  ctx.strokeRect(borderW / 2, headerH + borderW / 2, totalW - borderW, frameH + borderW);

  // Required bead colors/count legend at bottom
  if (legendH > 0) {
    const legendTop = headerH + borderW + frameH + borderW + legendLayout.paddingTop;
    ctx.font = `bold ${legendLayout.fontPx}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < legendColors.length; i++) {
      const item = legendColors[i];
      const col = i % legendLayout.columns;
      const row = Math.floor(i / legendLayout.columns);
      const x = borderW + legendLayout.gap + col * (legendLayout.chipW + legendLayout.gap);
      const y = legendTop + row * (legendLayout.chipH + legendLayout.gap);
      const radius = Math.max(4, Math.round(legendLayout.chipH * 0.18));
      const label = `${item.color.code}（${item.count}）`;

      roundRect(ctx, x, y, legendLayout.chipW, legendLayout.chipH, radius);
      ctx.fillStyle = item.color.hex;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = luminance(item.color.rgb) > 0.58 ? '#111827' : '#FFFFFF';
      ctx.fillText(label, x + legendLayout.chipW / 2, y + legendLayout.chipH / 2);
    }
  }

  onProgress?.(100);
  return canvas;
}

interface UsedColor {
  color: CompiledBeadColor;
  count: number;
}

function getUsedColorUsage(
  pattern: BeadPattern,
  colorMap: Map<string, CompiledBeadColor>,
): UsedColor[] {
  const counts = new Map<string, number>();
  for (const row of pattern.cells)
    for (const cell of row) {
      if (cell.isEmpty || !cell.colorId) continue;
      counts.set(cell.colorId, (counts.get(cell.colorId) ?? 0) + 1);
    }
  return [...counts.entries()]
    .map(([id, count]) => {
      const color = colorMap.get(id);
      return color ? { color, count } : null;
    })
    .filter((c): c is UsedColor => !!c)
    .sort((a, b) => a.color.code.localeCompare(b.color.code, 'zh-Hans-CN', { numeric: true }) || b.count - a.count);
}

function getLegendLayout(usedColors: UsedColor[], totalW: number, borderW: number, cellSize: number) {
  const fontPx = Math.max(14, Math.round(cellSize * 0.3));
  const gap = Math.max(6, Math.round(cellSize * 0.14));
  const chipH = Math.max(28, Math.round(fontPx * 1.85));
  const usableW = Math.max(1, totalW - borderW * 2 - gap * 2);
  const longest = usedColors.reduce((m, item) => Math.max(m, `${item.color.code}（${item.count}）`.length), 6);
  const minChipW = Math.max(Math.round(cellSize * 2.2), Math.round(longest * fontPx * 0.62 + fontPx * 1.6));
  const columns = Math.max(1, Math.floor((usableW + gap) / (minChipW + gap)));
  const chipW = Math.floor((usableW - gap * (columns - 1)) / columns);
  const rows = Math.ceil(usedColors.length / columns);
  const paddingTop = Math.max(10, Math.round(cellSize * 0.25));
  const paddingBottom = Math.max(12, Math.round(cellSize * 0.28));
  return {
    columns,
    chipW,
    chipH,
    gap,
    fontPx,
    paddingTop,
    height: paddingTop + rows * chipH + Math.max(0, rows - 1) * gap + paddingBottom,
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function luminance(rgb: [number, number, number]): number {
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Failed to create blob')), 'image/png');
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
