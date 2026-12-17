export const SUB_GRID_INTERVAL = 5;
export const MAJOR_GRID_INTERVAL = 10;

export type GridDividerKind = 'major' | 'sub' | 'cell';

export interface GridLineMetrics {
  cellLineWidth: number;
  subLineWidth: number;
  majorLineWidth: number;
  subHaloWidth: number;
  majorHaloWidth: number;
  outerFrameWidth: number;
}

export function classifyGridDivider(index: number): GridDividerKind {
  if (index > 0 && index % MAJOR_GRID_INTERVAL === 0) return 'major';
  if (index > 0 && index % SUB_GRID_INTERVAL === 0) return 'sub';
  return 'cell';
}

export function getGridLineMetrics(cellSize: number): GridLineMetrics {
  const highRes = cellSize >= 40;
  const cellLineWidth = highRes ? 1 : 0.75;
  const subLineWidth = highRes
    ? Math.max(2, Math.round(cellSize * 0.05))
    : Math.max(1.25, +(cellSize * 0.07).toFixed(2));
  const majorLineWidth = highRes
    ? Math.max(3, Math.round(cellSize * 0.083))
    : Math.max(2, +(cellSize * 0.12).toFixed(2));
  const subHaloWidth = subLineWidth + (highRes ? 2 : 1);
  const majorHaloWidth = majorLineWidth + (highRes ? 2.5 : 1.2);
  const outerFrameWidth = highRes ? Math.max(2, Math.round(cellSize * 0.04)) : 1.5;

  return {
    cellLineWidth,
    subLineWidth,
    majorLineWidth,
    subHaloWidth,
    majorHaloWidth,
    outerFrameWidth,
  };
}

export function computeRulerSize(cellSize: number, maxCoord: number): number {
  const isThreeDigits = maxCoord >= 100;
  if (cellSize >= 40) {
    return Math.max(26, Math.round(cellSize * (isThreeDigits ? 0.8 : 0.72)));
  }
  return Math.max(18, Math.round(cellSize * (isThreeDigits ? 1.05 : 0.9)));
}

export interface RulerDrawOptions {
  ox: number;
  oy: number;
  width: number;
  height: number;
  cellSize: number;
  rulerSize: number;
  highlightCell?: [number, number] | null;
}

export function drawCoordinateRulers(
  ctx: CanvasRenderingContext2D,
  opts: RulerDrawOptions,
): void {
  const { ox, oy, width, height, cellSize, rulerSize, highlightCell } = opts;
  if (rulerSize <= 0 || width <= 0 || height <= 0) return;

  const gridW = width * cellSize;
  const gridH = height * cellSize;
  const highRes = cellSize >= 40;
  const tickWidth = highRes ? 1 : 0.75;
  const maxCoord = Math.max(width, height);
  const baseFontPx = Math.max(
    8,
    Math.round(Math.min(cellSize, rulerSize) * (maxCoord >= 100 ? 0.34 : 0.43)),
  );
  const highlightRow = highlightCell ? highlightCell[0] : -1;
  const highlightCol = highlightCell ? highlightCell[1] : -1;

  ctx.save();

  // 1. Base ruler strips (top, bottom, left, right)
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(ox, oy - rulerSize, gridW, rulerSize);
  ctx.fillRect(ox, oy + gridH, gridW, rulerSize);
  ctx.fillRect(ox - rulerSize, oy, rulerSize, gridH);
  ctx.fillRect(ox + gridW, oy, rulerSize, gridH);

  // 2. Corner blocks
  ctx.fillStyle = '#EEF2F6';
  ctx.fillRect(ox - rulerSize, oy - rulerSize, rulerSize, rulerSize);
  ctx.fillRect(ox + gridW, oy - rulerSize, rulerSize, rulerSize);
  ctx.fillRect(ox - rulerSize, oy + gridH, rulerSize, rulerSize);
  ctx.fillRect(ox + gridW, oy + gridH, rulerSize, rulerSize);

  // 3. Per-column highlight bands & labels (top + bottom)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = 0; x < width; x++) {
    const colNum = x + 1;
    const isMajor = colNum % MAJOR_GRID_INTERVAL === 0;
    const isSub = !isMajor && colNum % SUB_GRID_INTERVAL === 0;
    const isActive = x === highlightCol;
    const cellX = ox + x * cellSize;

    if (isActive) {
      ctx.fillStyle = '#FCE7F3';
      ctx.fillRect(cellX, oy - rulerSize, cellSize, rulerSize);
      ctx.fillRect(cellX, oy + gridH, cellSize, rulerSize);
    } else if (isMajor) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cellX, oy - rulerSize, cellSize, rulerSize);
      ctx.fillRect(cellX, oy + gridH, cellSize, rulerSize);
    }

    const fontPx = colNum >= 100 ? Math.max(7, Math.round(baseFontPx * 0.9)) : baseFontPx;
    ctx.font = `${isActive || isMajor || isSub ? '700' : '500'} ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Arial, sans-serif`;
    ctx.fillStyle = isActive
      ? '#BE185D'
      : isMajor
        ? '#0F172A'
        : isSub
          ? '#334155'
          : '#64748B';

    const label = String(colNum);
    const cx = cellX + cellSize / 2;
    ctx.fillText(label, cx, oy - rulerSize / 2 + 0.5);
    ctx.fillText(label, cx, oy + gridH + rulerSize / 2 + 0.5);
  }

  // 4. Per-row highlight bands & labels (left + right)
  for (let y = 0; y < height; y++) {
    const rowNum = y + 1;
    const isMajor = rowNum % MAJOR_GRID_INTERVAL === 0;
    const isSub = !isMajor && rowNum % SUB_GRID_INTERVAL === 0;
    const isActive = y === highlightRow;
    const cellY = oy + y * cellSize;

    if (isActive) {
      ctx.fillStyle = '#FCE7F3';
      ctx.fillRect(ox - rulerSize, cellY, rulerSize, cellSize);
      ctx.fillRect(ox + gridW, cellY, rulerSize, cellSize);
    } else if (isMajor) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(ox - rulerSize, cellY, rulerSize, cellSize);
      ctx.fillRect(ox + gridW, cellY, rulerSize, cellSize);
    }

    const fontPx = rowNum >= 100 ? Math.max(7, Math.round(baseFontPx * 0.9)) : baseFontPx;
    ctx.font = `${isActive || isMajor || isSub ? '700' : '500'} ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Arial, sans-serif`;
    ctx.fillStyle = isActive
      ? '#BE185D'
      : isMajor
        ? '#0F172A'
        : isSub
          ? '#334155'
          : '#64748B';

    const label = String(rowNum);
    const cy = cellY + cellSize / 2 + 0.5;
    ctx.fillText(label, ox - rulerSize / 2, cy);
    ctx.fillText(label, ox + gridW + rulerSize / 2, cy);
  }

  // 5. Ruler tick dividers aligned with 1 / 5 / 10 cell lines
  const drawVerticalTick = (xIdx: number, color: string, lw: number) => {
    const px = ox + xIdx * cellSize;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(px, oy - rulerSize);
    ctx.lineTo(px, oy);
    ctx.moveTo(px, oy + gridH);
    ctx.lineTo(px, oy + gridH + rulerSize);
    ctx.stroke();
  };

  const drawHorizontalTick = (yIdx: number, color: string, lw: number) => {
    const py = oy + yIdx * cellSize;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(ox - rulerSize, py);
    ctx.lineTo(ox, py);
    ctx.moveTo(ox + gridW, py);
    ctx.lineTo(ox + gridW + rulerSize, py);
    ctx.stroke();
  };

  for (let x = 0; x <= width; x++) {
    const kind = classifyGridDivider(x);
    if (x === 0 || x === width) {
      drawVerticalTick(x, '#94A3B8', tickWidth);
    } else if (kind === 'major') {
      drawVerticalTick(x, '#475569', highRes ? 2.5 : 1.5);
    } else if (kind === 'sub') {
      drawVerticalTick(x, '#64748B', highRes ? 1.5 : 1.1);
    } else {
      drawVerticalTick(x, '#CBD5E1', tickWidth);
    }
  }

  for (let y = 0; y <= height; y++) {
    const kind = classifyGridDivider(y);
    if (y === 0 || y === height) {
      drawHorizontalTick(y, '#94A3B8', tickWidth);
    } else if (kind === 'major') {
      drawHorizontalTick(y, '#475569', highRes ? 2.5 : 1.5);
    } else if (kind === 'sub') {
      drawHorizontalTick(y, '#64748B', highRes ? 1.5 : 1.1);
    } else {
      drawHorizontalTick(y, '#CBD5E1', tickWidth);
    }
  }

  // 6. Subtle outer outline around ruler strip
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = tickWidth;
  ctx.strokeRect(
    ox - rulerSize,
    oy - rulerSize,
    gridW + rulerSize * 2,
    gridH + rulerSize * 2,
  );

  ctx.restore();
}

export interface GridOverlayOptions {
  ox: number;
  oy: number;
  width: number;
  height: number;
  cellSize: number;
}

export function drawMajorSubGridLines(
  ctx: CanvasRenderingContext2D,
  opts: GridOverlayOptions,
): void {
  const { ox, oy, width, height, cellSize } = opts;
  if (width <= 0 || height <= 0) return;

  const gridW = width * cellSize;
  const gridH = height * cellSize;
  const metrics = getGridLineMetrics(cellSize);

  const strokeLines = (
    indicesX: number[],
    indicesY: number[],
    strokeStyle: string,
    lineWidth: number,
  ) => {
    if (indicesX.length === 0 && indicesY.length === 0) return;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const bx of indicesX) {
      const px = ox + bx * cellSize;
      ctx.moveTo(px, oy);
      ctx.lineTo(px, oy + gridH);
    }
    for (const by of indicesY) {
      const py = oy + by * cellSize;
      ctx.moveTo(ox, py);
      ctx.lineTo(ox + gridW, py);
    }
    ctx.stroke();
  };

  const subX: number[] = [];
  const majorX: number[] = [];
  for (let x = SUB_GRID_INTERVAL; x < width; x += SUB_GRID_INTERVAL) {
    if (classifyGridDivider(x) === 'major') majorX.push(x);
    else subX.push(x);
  }

  const subY: number[] = [];
  const majorY: number[] = [];
  for (let y = SUB_GRID_INTERVAL; y < height; y += SUB_GRID_INTERVAL) {
    if (classifyGridDivider(y) === 'major') majorY.push(y);
    else subY.push(y);
  }

  ctx.save();
  ctx.lineCap = 'butt';

  // Every 5 cells (sub-major): soft light halo + medium slate stroke (visible on both light and black beads)
  strokeLines(subX, subY, 'rgba(255, 255, 255, 0.42)', metrics.subHaloWidth);
  strokeLines(subX, subY, 'rgba(15, 23, 42, 0.56)', metrics.subLineWidth);

  // Every 10 cells (major): crisp light halo + bold dark stroke drawn on top of 5-cell lines
  strokeLines(majorX, majorY, 'rgba(255, 255, 255, 0.54)', metrics.majorHaloWidth);
  strokeLines(majorX, majorY, 'rgba(15, 23, 42, 0.88)', metrics.majorLineWidth);

  // Crisp outer boundary frame separating bead grid from coordinate rulers
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.lineWidth = metrics.outerFrameWidth;
  ctx.strokeRect(ox, oy, gridW, gridH);

  ctx.restore();
}

export interface ExportHeaderSummaryInput {
  title?: string;
  width: number;
  height: number;
  colorCount: number;
  beadCount: number;
  /** Optional highlight descriptor shown instead of total color count, e.g. "高亮A01" or "高亮2色". */
  highlightLabel?: string;
}

export interface ExportHeaderSummary {
  title: string;
  stats: string;
  fullText: string;
}

export function formatExportHeaderSummary(
  input: ExportHeaderSummaryInput,
): ExportHeaderSummary {
  const cleanTitle = (input.title ?? '').trim().replace(/\s+/g, ' ');
  const colorSegment = input.highlightLabel?.trim()
    ? input.highlightLabel.trim()
    : `${input.colorCount}色`;
  const stats = `${input.width}×${input.height} ${colorSegment} ${input.beadCount}颗`;
  return {
    title: cleanTitle,
    stats,
    fullText: cleanTitle ? `${cleanTitle} ${stats}` : stats,
  };
}

export function sanitizeFilenameSegment(title?: string): string {
  return (title ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
}

export interface BatchHighlightEntryName {
  seq: string;
  displayTitle: string;
  fileName: string;
}

/**
 * Format 1-based zero-padded sequence names for per-color highlight batch export.
 * - Without title: "01.png", "02.png", ..., "20.png" (3 digits when total >= 100)
 * - With title "xx": "xx-01.png", "xx-02.png", ..., "xx-20.png"
 */
export function formatBatchHighlightEntryName(
  index: number,
  total: number,
  title?: string,
): BatchHighlightEntryName {
  const padLen = Math.max(2, String(Math.max(1, total)).length);
  const seq = String(Math.max(1, index + 1)).padStart(padLen, '0');
  const cleanTitle = (title ?? '').trim().replace(/\s+/g, ' ');
  const safeTitle = sanitizeFilenameSegment(title);
  const displayTitle = cleanTitle ? `${cleanTitle}-${seq}` : seq;
  const fileName = safeTitle ? `${safeTitle}-${seq}.png` : `${seq}.png`;
  return { seq, displayTitle, fileName };
}

export interface ExportHeaderDrawOptions extends ExportHeaderSummaryInput {
  totalW: number;
  borderW: number;
  headerH: number;
  cellSize: number;
}

export function drawExportHeaderBar(
  ctx: CanvasRenderingContext2D,
  opts: ExportHeaderDrawOptions,
): void {
  const { totalW, borderW, headerH, cellSize } = opts;
  const summary = formatExportHeaderSummary(opts);
  const maxTextW = Math.max(80, totalW - borderW * 2 - 24);
  const fontFamily = '"PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';
  let fontPx = Math.max(18, Math.round(cellSize * 0.56));
  const minFontPx = 14;
  const gapRatio = 0.65;

  const measurePair = (t: string, px: number) => {
    ctx.font = `700 ${px}px ${fontFamily}`;
    const titleW = t ? ctx.measureText(t).width : 0;
    ctx.font = `600 ${px}px ${fontFamily}`;
    const statsW = ctx.measureText(summary.stats).width;
    const gap = t ? Math.round(px * gapRatio) : 0;
    return { titleW, statsW, gap, total: titleW + gap + statsW };
  };

  let displayTitle = summary.title;
  let measured = measurePair(displayTitle, fontPx);

  // Shrink font proportionally if the line is wider than canvas
  if (measured.total > maxTextW) {
    fontPx = Math.max(minFontPx, Math.floor(fontPx * (maxTextW / measured.total)));
    measured = measurePair(displayTitle, fontPx);
  }

  // If still overflowing at minFontPx, truncate only the title and keep stats intact
  if (displayTitle && measured.total > maxTextW) {
    let lo = 1;
    let hi = displayTitle.length;
    let best = '…';
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const candidate = `${displayTitle.slice(0, mid)}…`;
      if (measurePair(candidate, fontPx).total <= maxTextW) {
        best = candidate;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    displayTitle = best;
    measured = measurePair(displayTitle, fontPx);
  }

  const centerY = headerH / 2 + 1;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  if (displayTitle) {
    const startX = (totalW - measured.total) / 2;
    ctx.font = `700 ${fontPx}px ${fontFamily}`;
    ctx.fillStyle = '#0F172A';
    ctx.fillText(displayTitle, startX, centerY);

    ctx.font = `600 ${fontPx}px ${fontFamily}`;
    ctx.fillStyle = '#334155';
    ctx.fillText(summary.stats, startX + measured.titleW + measured.gap, centerY);
  } else {
    ctx.textAlign = 'center';
    ctx.font = `700 ${fontPx}px ${fontFamily}`;
    ctx.fillStyle = '#1E293B';
    ctx.fillText(summary.stats, totalW / 2, centerY);
  }

  ctx.restore();
}
