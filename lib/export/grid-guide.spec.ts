import { describe, expect, it } from 'vitest';
import {
  classifyGridDivider,
  computeRulerSize,
  drawCoordinateRulers,
  drawMajorSubGridLines,
  getGridLineMetrics,
} from './grid-guide';

function createMockCtx() {
  const texts: Array<{ text: string; x: number; y: number; fillStyle: string; font: string }> = [];
  const strokes: Array<{
    strokeStyle: string;
    lineWidth: number;
    segments: Array<[number, number, number, number]>;
  }> = [];
  const fills: Array<{ fillStyle: string; x: number; y: number; w: number; h: number }> = [];
  const strokeRects: Array<{ strokeStyle: string; lineWidth: number; x: number; y: number; w: number; h: number }> = [];

  let currentSegments: Array<[number, number, number, number]> = [];
  let lastMove: [number, number] = [0, 0];

  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    save() {},
    restore() {},
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ fillStyle: String(this.fillStyle), x, y, w, h });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokeRects.push({
        strokeStyle: String(this.strokeStyle),
        lineWidth: this.lineWidth,
        x,
        y,
        w,
        h,
      });
    },
    fillText(text: string, x: number, y: number) {
      texts.push({ text, x, y, fillStyle: String(this.fillStyle), font: this.font });
    },
    beginPath() {
      currentSegments = [];
    },
    moveTo(x: number, y: number) {
      lastMove = [x, y];
    },
    lineTo(x: number, y: number) {
      currentSegments.push([lastMove[0], lastMove[1], x, y]);
    },
    stroke() {
      strokes.push({
        strokeStyle: String(this.strokeStyle),
        lineWidth: this.lineWidth,
        segments: [...currentSegments],
      });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    texts,
    strokes,
    fills,
    strokeRects,
  };
}

describe('grid-guide metrics and classification', () => {
  it('classifies cell, 5-cell sub, and 10-cell major dividers accurately', () => {
    expect(classifyGridDivider(0)).toBe('cell');
    expect(classifyGridDivider(1)).toBe('cell');
    expect(classifyGridDivider(4)).toBe('cell');
    expect(classifyGridDivider(5)).toBe('sub');
    expect(classifyGridDivider(10)).toBe('major');
    expect(classifyGridDivider(15)).toBe('sub');
    expect(classifyGridDivider(20)).toBe('major');
    expect(classifyGridDivider(29)).toBe('cell');
    expect(classifyGridDivider(30)).toBe('major');
  });

  it('produces monotonic 1/5/10 line widths for both export (60px) and preview (20px)', () => {
    const exp = getGridLineMetrics(60);
    expect(exp.cellLineWidth).toBe(1);
    expect(exp.subLineWidth).toBe(3);
    expect(exp.majorLineWidth).toBe(5);
    expect(exp.subHaloWidth).toBeGreaterThan(exp.subLineWidth);
    expect(exp.majorHaloWidth).toBeGreaterThan(exp.majorLineWidth);

    const prev = getGridLineMetrics(20);
    expect(prev.cellLineWidth).toBeLessThan(prev.subLineWidth);
    expect(prev.subLineWidth).toBeLessThan(prev.majorLineWidth);
    expect(prev.majorHaloWidth).toBeGreaterThan(prev.majorLineWidth);
  });

  it('expands ruler width slightly when coordinates reach 3 digits', () => {
    expect(computeRulerSize(60, 50)).toBe(43);
    expect(computeRulerSize(60, 120)).toBeGreaterThan(computeRulerSize(60, 50));
    expect(computeRulerSize(20, 50)).toBe(18);
    expect(computeRulerSize(20, 120)).toBeGreaterThan(computeRulerSize(20, 50));
  });
});

describe('drawCoordinateRulers and drawMajorSubGridLines', () => {
  it('draws 1-based labels on all four sides and highlights active hover row/col', () => {
    const mock = createMockCtx();
    drawCoordinateRulers(mock.ctx, {
      ox: 40,
      oy: 40,
      width: 12,
      height: 10,
      cellSize: 60,
      rulerSize: 40,
      highlightCell: [2, 4], // row 3, col 5
    });

    // 12 columns * 2 (top/bottom) + 10 rows * 2 (left/right) = 44 labels
    expect(mock.texts).toHaveLength(44);

    // Check top+bottom col 10 is emphasized dark bold
    const col10Labels = mock.texts.filter(t => t.text === '10' && (t.y < 40 || t.y > 40 + 600));
    expect(col10Labels).toHaveLength(2);
    expect(col10Labels.every(t => t.fillStyle === '#0F172A' && t.font.startsWith('700'))).toBe(true);

    // Check hovered col 5 and row 3 use pink accent
    const highlighted = mock.texts.filter(t => t.fillStyle === '#BE185D');
    expect(highlighted.map(t => t.text).sort()).toEqual(['3', '3', '5', '5']);
  });

  it('draws tiered 5-cell and 10-cell lines without overlap and wraps grid with outer frame', () => {
    const mock = createMockCtx();
    drawMajorSubGridLines(mock.ctx, {
      ox: 50,
      oy: 50,
      width: 25,
      height: 20,
      cellSize: 60,
    });

    // Expect 4 stroke calls: sub halo, sub line, major halo, major line
    expect(mock.strokes).toHaveLength(4);
    const [, subStroke, , majorStroke] = mock.strokes;

    expect(subStroke.lineWidth).toBe(3);
    expect(majorStroke.lineWidth).toBe(5);

    // Sub lines: x at 5, 15, 25(excluded since <width -> 5, 15) and y at 5, 15 -> 4 segments
    // Wait: width=25, x=5,15 (20 is major); height=20, y=5,15 (10 is major) -> 4 sub segments
    expect(subStroke.segments).toHaveLength(4);

    // Major lines: x at 10, 20; y at 10 -> 3 major segments
    expect(majorStroke.segments).toHaveLength(3);

    // Outer boundary frame drawn around exact grid bounds
    expect(mock.strokeRects).toHaveLength(1);
    expect(mock.strokeRects[0]).toMatchObject({ x: 50, y: 50, w: 25 * 60, h: 20 * 60 });
  });
});
