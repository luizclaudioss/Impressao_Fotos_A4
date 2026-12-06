import { describe, expect, it } from 'vitest';
import {
  analyzeImageAutoEnhance,
  applyEdgePreservingDenoise,
  applyToneAndColor,
  applyUnsharpMask,
  computeUpscalePlan,
  injectPngDpi,
  lanczos3Resize,
  needsPixelProcessing,
  processPhotoPixels,
  readPngDpi,
} from '../imageProcessor';
import { DEFAULT_ENHANCEMENT } from '../layoutMath';

function makeSolidImage(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    buf[o] = r;
    buf[o + 1] = g;
    buf[o + 2] = b;
    buf[o + 3] = a;
  }
  return buf;
}

describe('computeUpscalePlan', () => {
  it('upscales low-DPI photos to exact 300 DPI or 600 DPI target', () => {
    // 900x600 at 150 DPI -> 300 DPI needs 2x (1800x1200)
    const plan300 = computeUpscalePlan(900, 600, 150, 300);
    expect(plan300.dstW).toBe(1800);
    expect(plan300.dstH).toBe(1200);
    expect(plan300.factor).toBeCloseTo(2, 4);
    expect(plan300.achievedDpi).toBeCloseTo(300, 2);
    expect(plan300.wasCapped).toBe(false);

    // 900x600 at 150 DPI -> 600 DPI needs 4x (3600x2400)
    const plan600 = computeUpscalePlan(900, 600, 150, 600);
    expect(plan600.dstW).toBe(3600);
    expect(plan600.dstH).toBe(2400);
    expect(plan600.achievedDpi).toBeCloseTo(600, 2);
  });

  it('never downscales photos that already exceed the target DPI', () => {
    const plan = computeUpscalePlan(4000, 3000, 500, 300);
    expect(plan.dstW).toBe(4000);
    expect(plan.dstH).toBe(3000);
    expect(plan.factor).toBe(1);
    expect(plan.achievedDpi).toBe(500);
  });

  it('caps extreme upscales safely to prevent canvas memory exhaustion', () => {
    const plan = computeUpscalePlan(2400, 1800, 100, 600);
    expect(plan.dstW).toBeLessThanOrEqual(4800);
    expect(plan.dstH).toBeLessThanOrEqual(4800);
    expect(plan.dstW * plan.dstH).toBeLessThanOrEqual(16_500_000);
    expect(plan.wasCapped).toBe(true);
  });
});

describe('needsPixelProcessing', () => {
  it('returns false when native DPI and zero adjustments (preserves direct lossless bypass)', () => {
    expect(needsPixelProcessing(DEFAULT_ENHANCEMENT, 3000, 2000, 400)).toBe(false);
    expect(
      needsPixelProcessing({ ...DEFAULT_ENHANCEMENT, targetDpi: 300 }, 3000, 2000, 400),
    ).toBe(false);
  });

  it('returns true when upscaling or any enhancement slider is active', () => {
    expect(
      needsPixelProcessing({ ...DEFAULT_ENHANCEMENT, targetDpi: 300 }, 1000, 800, 150),
    ).toBe(true);
    expect(
      needsPixelProcessing({ ...DEFAULT_ENHANCEMENT, sharpness: 20 }, 3000, 2000, 400),
    ).toBe(true);
  });
});

describe('lanczos3Resize', () => {
  it('preserves uniform solid color accurately without brightness drift across 2x upscale', () => {
    const src = makeSolidImage(16, 12, 120, 185, 64, 255);
    const dst = lanczos3Resize(src, 16, 12, 32, 24);

    expect(dst.length).toBe(32 * 24 * 4);
    for (let i = 0; i < 32 * 24; i++) {
      const o = i * 4;
      expect(Math.abs(dst[o] - 120)).toBeLessThanOrEqual(1);
      expect(Math.abs(dst[o + 1] - 185)).toBeLessThanOrEqual(1);
      expect(Math.abs(dst[o + 2] - 64)).toBeLessThanOrEqual(1);
      expect(dst[o + 3]).toBe(255);
    }
  });

  it('preserves high-contrast edge transition cleanly when upscaling', () => {
    const w = 12;
    const h = 8;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const val = x < w / 2 ? 20 : 230;
        const o = (y * w + x) * 4;
        src[o] = val;
        src[o + 1] = val;
        src[o + 2] = val;
        src[o + 3] = 255;
      }
    }

    const dst = lanczos3Resize(src, w, h, 24, 16);
    // Far left should remain dark, far right should remain bright
    const leftPixel = dst[(8 * 24 + 2) * 4];
    const rightPixel = dst[(8 * 24 + 21) * 4];
    expect(leftPixel).toBeLessThan(30);
    expect(rightPixel).toBeGreaterThan(220);
  });
});

describe('Photo enhancement filters', () => {
  it('converts color image to pure monochrome when saturation is -100', () => {
    const buf = makeSolidImage(8, 8, 220, 80, 40);
    applyToneAndColor(buf, { ...DEFAULT_ENHANCEMENT, saturation: -100 });
    expect(buf[0]).toBe(buf[1]);
    expect(buf[1]).toBe(buf[2]);
  });

  it('brightens dark images when brightness is positive and warms red over blue', () => {
    const buf = makeSolidImage(8, 8, 80, 80, 80);
    applyToneAndColor(buf, { ...DEFAULT_ENHANCEMENT, brightness: 20, warmth: 15 });
    expect(buf[0]).toBeGreaterThan(95);
    expect(buf[0]).toBeGreaterThan(buf[2]);
  });

  it('smooths noise while preserving a sharp edge with edge-preserving denoise', () => {
    const w = 12;
    const h = 12;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const base = x < 6 ? 40 : 210;
        const noise = (x + y) % 2 === 0 ? 6 : -6;
        const v = base + noise;
        src[o] = v;
        src[o + 1] = v;
        src[o + 2] = v;
        src[o + 3] = 255;
      }
    }
    const denoised = applyEdgePreservingDenoise(src, w, h, 60);
    // Flat left region variance decreases while edge contrast remains strong
    const leftVal = denoised[(6 * w + 2) * 4];
    const rightVal = denoised[(6 * w + 9) * 4];
    expect(Math.abs(leftVal - 40)).toBeLessThan(5);
    expect(Math.abs(rightVal - 210)).toBeLessThan(5);
    expect(rightVal - leftVal).toBeGreaterThan(150);
  });

  it('enhances local edge contrast via luminance Unsharp Mask', () => {
    const w = 10;
    const h = 10;
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const v = x < 5 ? 90 : 160;
        buf[o] = v;
        buf[o + 1] = v;
        buf[o + 2] = v;
        buf[o + 3] = 255;
      }
    }
    applyUnsharpMask(buf, w, h, 80, 1);
    const leftEdge = buf[(5 * w + 4) * 4];
    const rightEdge = buf[(5 * w + 5) * 4];
    expect(leftEdge).toBeLessThan(90);
    expect(rightEdge).toBeGreaterThan(160);
  });

  it('auto-enhance analyzer suggests brightness lift for underexposed flat photos', () => {
    const darkFlat = makeSolidImage(40, 40, 55, 58, 60);
    const suggestion = analyzeImageAutoEnhance(darkFlat, 40, 40);
    expect(suggestion.brightness).toBeGreaterThan(5);
    expect(suggestion.contrast).toBeGreaterThan(10);
    expect(suggestion.sharpness).toBeGreaterThan(0);
  });

  it('runs end-to-end processPhotoPixels pipeline cleanly', () => {
    const src = makeSolidImage(16, 12, 90, 110, 130);
    const out = processPhotoPixels(src, 16, 12, 32, 24, {
      preset: 'vivid',
      targetDpi: 300,
      brightness: 10,
      contrast: 12,
      saturation: 15,
      warmth: 4,
      sharpness: 30,
      denoise: 15,
    });
    expect(out.length).toBe(32 * 24 * 4);
    expect(out[3]).toBe(255);
  });
});

describe('PNG pHYs DPI metadata injection', () => {
  it('injects and reads back exact 300 DPI and 600 DPI pHYs chunks', () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));

    expect(readPngDpi(pngBytes)).toBeNull();

    const png300 = injectPngDpi(pngBytes, 300);
    expect(readPngDpi(png300)).toBe(300);
    expect(png300.byteLength).toBe(pngBytes.byteLength + 21);

    // Replacing an existing pHYs chunk with 600 DPI should not duplicate chunks
    const png600 = injectPngDpi(png300, 600);
    expect(readPngDpi(png600)).toBe(600);
    expect(png600.byteLength).toBe(png300.byteLength);
  });
});
