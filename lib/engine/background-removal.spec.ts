import { describe, expect, it } from 'vitest';
import {
  detectDominantBorderColor,
  removePatternBorderBackground,
  removeSolidBorderBackground,
} from './background-removal';
import { downscale } from './downscaler';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';

function setPixel(
  buf: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number = 255,
) {
  const i = (y * w + x) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

describe('background-removal', () => {
  it('removes outer solid background while preserving enclosed same-color interior pixels', () => {
    // 7x7 white background with a black 5x5 outline ring (1..5) and a white 3x3 interior (2..4)
    const w = 7;
    const h = 7;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const isRing = x >= 1 && x <= 5 && y >= 1 && y <= 5 && (x === 1 || x === 5 || y === 1 || y === 5);
        if (isRing) {
          setPixel(data, w, x, y, 20, 20, 20, 255);
        } else {
          // Outer border uses slightly noisy JPEG-like white (252..255)
          const v = x === 0 || y === 0 ? 252 : 255;
          setPixel(data, w, x, y, v, v, v, 255);
        }
      }
    }

    const detected = detectDominantBorderColor(data, w, h);
    expect(detected).not.toBeNull();
    expect(detected![0]).toBeGreaterThanOrEqual(250);

    const res = removeSolidBorderBackground(data, w, h, { tolerance: 15 });
    // Outer ring of 7x7 has 24 pixels -> all 24 removed
    expect(res.removedPixels).toBe(24);

    // Outer pixel (0,0) is now transparent
    expect(data[3]).toBe(0);
    // Black outline pixel (1,1) stays opaque
    expect(data[(1 * w + 1) * 4 + 3]).toBe(255);
    // Interior white pixel (3,3) enclosed by the black ring MUST stay opaque!
    expect(data[(3 * w + 3) * 4 + 3]).toBe(255);
  });

  it('downscaler marks transparent background cells empty and does not bleed bg color into edge cells', () => {
    // 4x2 image downscaled to 2x1:
    // Left 2x2 cell is transparent white (255,255,255,0);
    // Right 2x2 cell has 3 opaque pure-red pixels (220,20,20,255) and 1 transparent white pixel (255,255,255,0).
    const srcW = 4;
    const srcH = 2;
    const data = new Uint8ClampedArray(srcW * srcH * 4);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        setPixel(data, srcW, x, y, 255, 255, 255, 0);
      }
    }
    setPixel(data, srcW, 2, 0, 220, 20, 20, 255);
    setPixel(data, srcW, 3, 0, 220, 20, 20, 255);
    setPixel(data, srcW, 2, 1, 220, 20, 20, 255);
    setPixel(data, srcW, 3, 1, 255, 255, 255, 0);

    for (const mode of ['average', 'dominant', 'edge-aware'] as const) {
      const out = downscale(data, srcW, srcH, 2, 1, mode);
      expect(out[0].empty).toBe(true);
      expect(out[1].empty).toBeFalsy();
      // Must match pure red (220, 20, 20) without white bleed!
      expect(out[1].r).toBeCloseTo(220, 0);
      expect(out[1].g).toBeCloseTo(20, 0);
      expect(out[1].b).toBeCloseTo(20, 0);
    }
  });

  it('removes outer background cells on recognized BeadPattern while keeping interior cells', () => {
    const palette: CompiledBeadColor[] = [
      { id: 'w', brand: 'mard', code: 'H01', name: 'White', hex: '#FFFFFF', rgb: [255, 255, 255], lab: [100, 0, 0], source: '', license: '' },
      { id: 'k', brand: 'mard', code: 'H07', name: 'Black', hex: '#111111', rgb: [17, 17, 17], lab: [5, 0, 0], source: '', license: '' },
    ];
    const pattern: BeadPattern = {
      version: 1,
      metadata: { brand: 'mard', width: 5, height: 5, dithering: 'none', background: 'white', createdAt: '' },
      cells: [
        [{ colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }],
        [{ colorId: 'w' }, { colorId: 'k' }, { colorId: 'k' }, { colorId: 'k' }, { colorId: 'w' }],
        [{ colorId: 'w' }, { colorId: 'k' }, { colorId: 'w' }, { colorId: 'k' }, { colorId: 'w' }],
        [{ colorId: 'w' }, { colorId: 'k' }, { colorId: 'k' }, { colorId: 'k' }, { colorId: 'w' }],
        [{ colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }, { colorId: 'w' }],
      ],
    };

    const cleaned = removePatternBorderBackground(pattern, palette, 20);
    expect(cleaned.cells[0][0].isEmpty).toBe(true);
    expect(cleaned.cells[1][1].isEmpty).toBeFalsy();
    expect(cleaned.cells[1][1].colorId).toBe('k');
    // Center white cell enclosed by black ring stays intact
    expect(cleaned.cells[2][2].isEmpty).toBeFalsy();
    expect(cleaned.cells[2][2].colorId).toBe('w');
  });
});
