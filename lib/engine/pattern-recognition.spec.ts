import { describe, expect, it } from 'vitest';
import type { CompiledBeadColor } from '@/lib/types/bead';
import mardPalette from '@/lib/data/palettes/mard.json';
import {
  applyWhiteBalance,
  clusterSamplesOklab,
  estimateWhiteBalanceGain,
  sampleCellColor,
  samplesToCells,
  type PixelBuffer,
} from './pattern-recognition';

const mard = mardPalette as CompiledBeadColor[];

function makeSolidBuffer(width: number, height: number, fill: [number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function paintRect(
  buf: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: [number, number, number]
) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * buf.width + x) * 4;
      buf.data[o] = color[0];
      buf.data[o + 1] = color[1];
      buf.data[o + 2] = color[2];
      buf.data[o + 3] = 255;
    }
  }
}

describe('pattern-recognition', () => {
  it('extracts true fill color even when dark printed code text sits in the cell center', () => {
    // 40x40 cell with dark grid border, yellow fill, and heavy black code glyph block in center
    const fill: [number, number, number] = [248, 215, 72];
    const buf = makeSolidBuffer(40, 40, [40, 40, 40]);
    paintRect(buf, 2, 2, 38, 38, fill);
    // Simulate printed black color code strokes occupying ~20% in the center
    paintRect(buf, 13, 14, 27, 26, [18, 18, 18]);

    const [r, g, b] = sampleCellColor(buf, 0, 0, 40, 40);
    expect(Math.abs(r - fill[0])).toBeLessThanOrEqual(4);
    expect(Math.abs(g - fill[1])).toBeLessThanOrEqual(4);
    expect(Math.abs(b - fill[2])).toBeLessThanOrEqual(4);
  });

  it('extracts dark navy fill color even when white printed code text sits in the cell center', () => {
    const fill: [number, number, number] = [26, 48, 112];
    const buf = makeSolidBuffer(40, 40, [200, 200, 200]);
    paintRect(buf, 2, 2, 38, 38, fill);
    paintRect(buf, 14, 15, 26, 25, [252, 252, 252]);

    const [r, g, b] = sampleCellColor(buf, 0, 0, 40, 40);
    expect(Math.abs(r - fill[0])).toBeLessThanOrEqual(4);
    expect(Math.abs(g - fill[1])).toBeLessThanOrEqual(4);
    expect(Math.abs(b - fill[2])).toBeLessThanOrEqual(4);
  });

  it('merges 6-bit RGB bin-boundary values and JPEG jitter into a single bead code', () => {
    // 127 vs 128 used to split across 6-bit RGB bins (127>>2=31 vs 128>>2=32)
    const noisyGray = [
      { r: 127, g: 127, b: 127 },
      { r: 128, g: 128, b: 128 },
      { r: 126, g: 129, b: 127 },
      { r: 129, g: 127, b: 128 },
    ];
    const { centroids } = clusterSamplesOklab(noisyGray);
    expect(centroids.length).toBe(1);

    const cells = samplesToCells(noisyGray, 2, 2, mard);
    const ids = new Set(cells.flat().map(c => c.colorId));
    expect(ids.size).toBe(1);
  });

  it('keeps distinct colors separated during Oklab clustering', () => {
    const distinct = [
      { r: 230, g: 60, b: 60 },
      { r: 60, g: 180, b: 90 },
      { r: 50, g: 110, b: 220 },
      { r: 240, g: 220, b: 70 },
    ];
    const { centroids } = clusterSamplesOklab(distinct);
    expect(centroids.length).toBe(4);
  });

  it('is a strict no-op on clean digital white and gently neutralizes warm-cast photos', () => {
    const cleanImg = makeSolidBuffer(40, 40, [255, 255, 255]);
    const cleanGain = estimateWhiteBalanceGain([{ r: 255, g: 255, b: 255 }], cleanImg);
    expect(cleanGain).toEqual([1, 1, 1]);

    // Warm incandescent paper cast on margins
    const warmImg = makeSolidBuffer(40, 40, [246, 228, 198]);
    const warmGain = estimateWhiteBalanceGain([{ r: 246, g: 228, b: 198 }], warmImg);
    expect(warmGain[2]).toBeGreaterThan(warmGain[0]);

    const corrected = applyWhiteBalance([{ r: 246, g: 228, b: 198 }], warmGain)[0];
    const beforeSpread = 246 - 198;
    const afterSpread = Math.max(corrected.r, corrected.g, corrected.b) - Math.min(corrected.r, corrected.g, corrected.b);
    expect(afterSpread).toBeLessThan(beforeSpread * 0.4);
  });
});
