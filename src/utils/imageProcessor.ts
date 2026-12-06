import type { EnhancePresetId, PhotoEnhancement, TargetDpiMode } from '../types';
import { DEFAULT_ENHANCEMENT } from './layoutMath';

export const MAX_PROCESSED_DIM = 4800;
export const MAX_PROCESSED_PIXELS = 16_000_000;
export const MAX_UPSCALE_FACTOR = 4;

export interface UpscalePlan {
  dstW: number;
  dstH: number;
  factor: number;
  achievedDpi: number;
  wasCapped: boolean;
}

export const ENHANCE_PRESETS: Record<
  Exclude<EnhancePresetId, 'auto'>,
  Omit<PhotoEnhancement, 'preset' | 'targetDpi'>
> = {
  none: {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    sharpness: 0,
    denoise: 0,
  },
  portrait: {
    brightness: 6,
    contrast: 8,
    saturation: 6,
    warmth: 7,
    sharpness: 22,
    denoise: 18,
  },
  vivid: {
    brightness: 4,
    contrast: 16,
    saturation: 22,
    warmth: 3,
    sharpness: 36,
    denoise: 10,
  },
  bw: {
    brightness: 3,
    contrast: 22,
    saturation: -100,
    warmth: 0,
    sharpness: 32,
    denoise: 12,
  },
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clampByte(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

export function getEffectiveEnhancement(enh?: PhotoEnhancement): PhotoEnhancement {
  return enh ?? DEFAULT_ENHANCEMENT;
}

export function hasToneOrFilterAdjustments(enh: PhotoEnhancement): boolean {
  return (
    enh.brightness !== 0 ||
    enh.contrast !== 0 ||
    enh.saturation !== 0 ||
    enh.warmth !== 0 ||
    enh.sharpness > 0 ||
    enh.denoise > 0
  );
}

export function computeUpscalePlan(
  natW: number,
  natH: number,
  currentDpi: number,
  targetDpi: TargetDpiMode,
): UpscalePlan {
  if (
    targetDpi === 'native' ||
    !Number.isFinite(currentDpi) ||
    currentDpi <= 0 ||
    currentDpi >= targetDpi - 0.5
  ) {
    return {
      dstW: natW,
      dstH: natH,
      factor: 1,
      achievedDpi: currentDpi,
      wasCapped: false,
    };
  }

  const rawFactor = targetDpi / currentDpi;
  const maxByDim = Math.min(MAX_PROCESSED_DIM / natW, MAX_PROCESSED_DIM / natH);
  const maxByPixels = Math.sqrt(MAX_PROCESSED_PIXELS / (natW * natH));
  const safeFactor = Math.max(1, Math.min(rawFactor, maxByDim, maxByPixels, MAX_UPSCALE_FACTOR));

  const dstW = Math.max(natW, Math.round(natW * safeFactor));
  const dstH = Math.max(natH, Math.round(natH * safeFactor));
  const actualFactor = dstW / natW;

  return {
    dstW,
    dstH,
    factor: actualFactor,
    achievedDpi: currentDpi * actualFactor,
    wasCapped: safeFactor < rawFactor - 0.01,
  };
}

export function needsPixelProcessing(
  enh: PhotoEnhancement,
  natW: number,
  natH: number,
  currentDpi: number,
): boolean {
  if (hasToneOrFilterAdjustments(enh)) return true;
  const plan = computeUpscalePlan(natW, natH, currentDpi, enh.targetDpi);
  return plan.dstW > natW || plan.dstH > natH;
}

export function getEnhancementSignature(
  photoKey: string,
  enh: PhotoEnhancement,
  dstW: number,
  dstH: number,
): string {
  return [
    photoKey,
    dstW,
    dstH,
    enh.targetDpi,
    enh.brightness,
    enh.contrast,
    enh.saturation,
    enh.warmth,
    enh.sharpness,
    enh.denoise,
  ].join('|');
}

/**
 * Lightweight CSS filter approximation for 60fps slider previews before
 * the Web Worker finishes pixel-accurate processing.
 */
export function buildPreviewCssFilter(enh: PhotoEnhancement): string {
  const parts: string[] = [];
  if (enh.brightness !== 0) {
    parts.push(`brightness(${(1 + enh.brightness / 100).toFixed(3)})`);
  }
  if (enh.contrast !== 0) {
    parts.push(`contrast(${(1 + enh.contrast / 85).toFixed(3)})`);
  }
  if (enh.saturation !== 0) {
    parts.push(`saturate(${Math.max(0, 1 + enh.saturation / 100).toFixed(3)})`);
  }
  if (enh.warmth > 0) {
    parts.push(`sepia(${(enh.warmth / 140).toFixed(3)})`);
  } else if (enh.warmth < 0) {
    parts.push(`hue-rotate(${(enh.warmth * 0.35).toFixed(1)}deg)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Analyzes luminance histogram, saturation, and white balance to suggest
 * natural print-ready auto-enhancement values.
 */
export function analyzeImageAutoEnhance(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Omit<PhotoEnhancement, 'preset' | 'targetDpi'> {
  const totalPixels = width * height;
  if (totalPixels === 0) {
    return { ...ENHANCE_PRESETS.none };
  }

  const stride = Math.max(1, Math.floor(totalPixels / 25000));
  const lumHist = new Uint32Array(256);
  let samples = 0;
  let sumLum = 0;
  let sumSat = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < totalPixels; i += stride) {
    const o = i * 4;
    if (rgba[o + 3] < 16) continue;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    lumHist[lum]++;
    sumLum += lum;
    sumR += r;
    sumG += g;
    sumB += b;

    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (maxC > 0) {
      sumSat += (maxC - minC) / maxC;
    }
    samples++;
  }

  if (samples === 0) {
    return { ...ENHANCE_PRESETS.none };
  }

  const p2Target = samples * 0.02;
  const p98Target = samples * 0.98;
  let acc = 0;
  let p2 = 0;
  let p98 = 255;
  for (let v = 0; v < 256; v++) {
    acc += lumHist[v];
    if (acc >= p2Target) {
      p2 = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += lumHist[v];
    if (acc >= p98Target) {
      p98 = v;
      break;
    }
  }

  const meanLum = sumLum / samples;
  const meanSat = sumSat / samples;
  const dynamicRange = Math.max(20, p98 - p2);

  // Ideal print paper average luminance sits around ~126..138
  let brightness = Math.round((132 - meanLum) * 0.24);
  brightness = clamp(brightness, -12, 20);

  // Boost contrast when dynamic range is compressed
  let contrast = Math.round(((232 - dynamicRange) / 232) * 34 + 6);
  contrast = clamp(contrast, 6, 24);

  // Gently lift muted colors without oversaturating vivid photos
  let saturation = Math.round((0.44 - meanSat) * 42);
  saturation = clamp(saturation, 4, 18);

  // Gentle grey-world warmth correction (only corrects strong casts softly)
  const avgR = sumR / samples;
  const avgG = sumG / samples;
  const avgB = sumB / samples;
  const rbDiff = avgR - avgB;
  let warmth = 0;
  if (Math.abs(rbDiff) > 16 && avgG > 20) {
    warmth = clamp(Math.round(-rbDiff * 0.14), -10, 10);
  }

  // Optimal print sharpness & light denoise
  const sharpness = 30;
  const denoise = totalPixels < 1_800_000 ? 18 : 10;

  return {
    brightness,
    contrast,
    saturation,
    warmth,
    sharpness,
    denoise,
  };
}

/**
 * Fast 3×3 edge-preserving (bilateral-inspired) denoise filter.
 * Smooths JPEG/ISO grain in flat areas while preserving crisp edges.
 */
export function applyEdgePreservingDenoise(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): Uint8ClampedArray {
  if (strength <= 0 || width < 3 || height < 3) {
    return src;
  }

  const out = new Uint8ClampedArray(src.length);
  const s = clamp(strength, 0, 100) / 100;
  const sigmaRange = 12 + s * 30; // color tolerance
  const invTwoSigmaSq = 1 / (2 * sigmaRange * sigmaRange);
  const mix = 0.25 + s * 0.65;

  // Precompute range weight LUT for color difference 0..765 (|dr|+|dg|+|db|)
  const lut = new Float32Array(766);
  for (let d = 0; d <= 765; d++) {
    const avgD = d / 3;
    lut[d] = Math.exp(-(avgD * avgD) * invTwoSigmaSq);
  }

  // Copy borders intact
  const rowStride = width * 4;
  out.set(src.subarray(0, rowStride), 0);
  out.set(src.subarray((height - 1) * rowStride), (height - 1) * rowStride);

  const offsets = [
    -rowStride - 4,
    -rowStride,
    -rowStride + 4,
    -4,
    4,
    rowStride - 4,
    rowStride,
    rowStride + 4,
  ];
  const spatialWeights = [0.65, 0.9, 0.65, 0.9, 0.9, 0.65, 0.9, 0.65];

  for (let y = 1; y < height - 1; y++) {
    const rowStart = y * rowStride;
    // Left & right border pixels
    out[rowStart] = src[rowStart];
    out[rowStart + 1] = src[rowStart + 1];
    out[rowStart + 2] = src[rowStart + 2];
    out[rowStart + 3] = src[rowStart + 3];

    const lastIdx = rowStart + (width - 1) * 4;
    out[lastIdx] = src[lastIdx];
    out[lastIdx + 1] = src[lastIdx + 1];
    out[lastIdx + 2] = src[lastIdx + 2];
    out[lastIdx + 3] = src[lastIdx + 3];

    for (let x = 1; x < width - 1; x++) {
      const idx = rowStart + x * 4;
      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      let wSum = 1.25;
      let rSum = cr * 1.25;
      let gSum = cg * 1.25;
      let bSum = cb * 1.25;

      for (let k = 0; k < 8; k++) {
        const nIdx = idx + offsets[k];
        const nr = src[nIdx];
        const ng = src[nIdx + 1];
        const nb = src[nIdx + 2];

        const diff =
          (cr > nr ? cr - nr : nr - cr) +
          (cg > ng ? cg - ng : ng - cg) +
          (cb > nb ? cb - nb : nb - cb);

        const w = spatialWeights[k] * lut[diff];
        wSum += w;
        rSum += nr * w;
        gSum += ng * w;
        bSum += nb * w;
      }

      const invW = 1 / wSum;
      const fr = rSum * invW;
      const fg = gSum * invW;
      const fb = bSum * invW;

      out[idx] = clampByte(cr + (fr - cr) * mix);
      out[idx + 1] = clampByte(cg + (fg - cg) * mix);
      out[idx + 2] = clampByte(cb + (fb - cb) * mix);
      out[idx + 3] = src[idx + 3];
    }
  }

  return out;
}

function lanczos3Kernel(x: number): number {
  const ax = x < 0 ? -x : x;
  if (ax < 1e-8) return 1;
  if (ax >= 3) return 0;
  const pix = Math.PI * ax;
  return (Math.sin(pix) / pix) * (Math.sin(pix / 3) / (pix / 3));
}

interface FilterTable {
  starts: Int32Array;
  counts: Int32Array;
  weights: Float32Array;
  maxTaps: number;
}

function buildLanczosTable(srcLen: number, dstLen: number): FilterTable {
  const scale = srcLen / dstLen;
  const filterScale = scale > 1 ? scale : 1; // anti-aliasing if downscaling
  const support = 3 * filterScale;
  const maxTaps = Math.ceil(support * 2) + 2;

  const starts = new Int32Array(dstLen);
  const counts = new Int32Array(dstLen);
  const weights = new Float32Array(dstLen * maxTaps);

  for (let dst = 0; dst < dstLen; dst++) {
    const center = (dst + 0.5) * scale - 0.5;
    const left = Math.max(0, Math.ceil(center - support));
    const right = Math.min(srcLen - 1, Math.floor(center + support));
    const count = Math.max(1, right - left + 1);

    starts[dst] = left;
    counts[dst] = count;

    const base = dst * maxTaps;
    let wSum = 0;
    for (let i = 0; i < count; i++) {
      const w = lanczos3Kernel((left + i - center) / filterScale);
      weights[base + i] = w;
      wSum += w;
    }

    if (Math.abs(wSum) > 1e-8) {
      const inv = 1 / wSum;
      for (let i = 0; i < count; i++) {
        weights[base + i] *= inv;
      }
    } else {
      weights[base] = 1;
      counts[dst] = 1;
    }
  }

  return { starts, counts, weights, maxTaps };
}

/**
 * Separable 2-pass Lanczos-3 resampler with floating-point intermediate precision.
 * Preserves sharp diagonals and avoids blocky/blurry artifacts during DPI upscaling.
 */
export function lanczos3Resize(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(src);
  }

  const hTable = buildLanczosTable(srcW, dstW);
  const vTable = buildLanczosTable(srcH, dstH);

  // Pass 1: Horizontal (srcW x srcH -> dstW x srcH) in Float32 for zero intermediate banding
  const temp = new Float32Array(dstW * srcH * 4);
  const hMax = hTable.maxTaps;

  for (let y = 0; y < srcH; y++) {
    const srcRow = y * srcW * 4;
    const dstRow = y * dstW * 4;

    for (let dx = 0; dx < dstW; dx++) {
      const start = hTable.starts[dx];
      const count = hTable.counts[dx];
      const wBase = dx * hMax;

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let k = 0; k < count; k++) {
        const w = hTable.weights[wBase + k];
        const sIdx = srcRow + (start + k) * 4;
        r += src[sIdx] * w;
        g += src[sIdx + 1] * w;
        b += src[sIdx + 2] * w;
        a += src[sIdx + 3] * w;
      }

      const dIdx = dstRow + dx * 4;
      temp[dIdx] = r;
      temp[dIdx + 1] = g;
      temp[dIdx + 2] = b;
      temp[dIdx + 3] = a;
    }
  }

  // Pass 2: Vertical (dstW x srcH -> dstW x dstH)
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const vMax = vTable.maxTaps;
  const tempRowStride = dstW * 4;

  for (let dy = 0; dy < dstH; dy++) {
    const start = vTable.starts[dy];
    const count = vTable.counts[dy];
    const wBase = dy * vMax;
    const dstRow = dy * tempRowStride;

    for (let dx = 0; dx < dstW; dx++) {
      const colOffset = dx * 4;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let k = 0; k < count; k++) {
        const w = vTable.weights[wBase + k];
        const tIdx = (start + k) * tempRowStride + colOffset;
        r += temp[tIdx] * w;
        g += temp[tIdx + 1] * w;
        b += temp[tIdx + 2] * w;
        a += temp[tIdx + 3] * w;
      }

      const oIdx = dstRow + colOffset;
      out[oIdx] = clampByte(r);
      out[oIdx + 1] = clampByte(g);
      out[oIdx + 2] = clampByte(b);
      out[oIdx + 3] = clampByte(a);
    }
  }

  return out;
}

/**
 * Applies smooth exposure/brightness, S-curve contrast, warmth, and vibrance-aware saturation.
 * Mutates `rgba` in place for memory efficiency.
 */
export function applyToneAndColor(
  rgba: Uint8ClampedArray,
  enh: PhotoEnhancement,
): void {
  const { brightness, contrast, saturation, warmth } = enh;
  if (brightness === 0 && contrast === 0 && saturation === 0 && warmth === 0) {
    return;
  }

  // Build 256-entry tone LUT for brightness + smooth contrast
  const toneLut = new Float32Array(256);
  const brightShift = brightness * 1.4;
  const gamma = brightness >= 0 ? 1 / (1 + brightness / 120) : 1 + Math.abs(brightness) / 110;
  const contrastFactor = 1 + contrast / 65;

  for (let v = 0; v < 256; v++) {
    let n = v / 255;
    // Soft highlight-preserving gamma + slight linear lift
    if (brightness !== 0) {
      n = Math.pow(n, gamma) + brightShift / 510;
    }
    // Contrast around midtone 0.5 with soft shoulder
    if (contrast !== 0) {
      n = (n - 0.5) * contrastFactor + 0.5;
    }
    toneLut[v] = clamp(n * 255, 0, 255);
  }

  const warmR = warmth * 0.72;
  const warmG = warmth * 0.12;
  const warmB = -warmth * 0.78;
  const satAmount = saturation / 100; // -1..0.5

  for (let i = 0; i < rgba.length; i += 4) {
    let r = toneLut[rgba[i]];
    let g = toneLut[rgba[i + 1]];
    let b = toneLut[rgba[i + 2]];

    if (warmth !== 0) {
      r = clamp(r + warmR, 0, 255);
      g = clamp(g + warmG, 0, 255);
      b = clamp(b + warmB, 0, 255);
    }

    if (satAmount !== 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      let effSat = satAmount;
      if (satAmount > 0) {
        // Vibrance weighting: protect already vivid pixels from clipping
        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
        const curSat = maxC > 1 ? (maxC - minC) / maxC : 0;
        effSat = satAmount * (1 - 0.45 * curSat);
      }
      const scale = 1 + effSat;
      r = lum + (r - lum) * scale;
      g = lum + (g - lum) * scale;
      b = lum + (b - lum) * scale;
    }

    rgba[i] = clampByte(r);
    rgba[i + 1] = clampByte(g);
    rgba[i + 2] = clampByte(b);
  }
}

/**
 * Luminance-only Unsharp Mask (USM) with threshold and halo clamping.
 * Enhances crisp detail for photo printing without color fringing or harsh halos.
 */
export function applyUnsharpMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sharpness: number,
  upscaleFactor = 1,
): void {
  if (sharpness <= 0 || width < 3 || height < 3) return;

  const pixelCount = width * height;
  const lum = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    lum[i] = 0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2];
  }

  // Separable 5-tap Gaussian kernel [1, 4, 6, 4, 1] / 16 (wider pass when upscaled > 1.5x)
  const useWide = upscaleFactor >= 1.5;
  const tmp = new Float32Array(pixelCount);
  const blurred = new Float32Array(pixelCount);

  if (useWide) {
    // 5-tap horizontal
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const xm2 = x >= 2 ? x - 2 : 0;
        const xm1 = x >= 1 ? x - 1 : 0;
        const xp1 = x + 1 < width ? x + 1 : width - 1;
        const xp2 = x + 2 < width ? x + 2 : width - 1;
        tmp[row + x] =
          (lum[row + xm2] +
            4 * lum[row + xm1] +
            6 * lum[row + x] +
            4 * lum[row + xp1] +
            lum[row + xp2]) *
          0.0625;
      }
    }
    // 5-tap vertical
    for (let y = 0; y < height; y++) {
      const ym2 = (y >= 2 ? y - 2 : 0) * width;
      const ym1 = (y >= 1 ? y - 1 : 0) * width;
      const y0 = y * width;
      const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
      const yp2 = (y + 2 < height ? y + 2 : height - 1) * width;
      for (let x = 0; x < width; x++) {
        blurred[y0 + x] =
          (tmp[ym2 + x] +
            4 * tmp[ym1 + x] +
            6 * tmp[y0 + x] +
            4 * tmp[yp1 + x] +
            tmp[yp2 + x]) *
          0.0625;
      }
    }
  } else {
    // 3-tap [1, 2, 1] / 4 horizontal
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const xm1 = x >= 1 ? x - 1 : 0;
        const xp1 = x + 1 < width ? x + 1 : width - 1;
        tmp[row + x] = (lum[row + xm1] + 2 * lum[row + x] + lum[row + xp1]) * 0.25;
      }
    }
    // 3-tap vertical
    for (let y = 0; y < height; y++) {
      const ym1 = (y >= 1 ? y - 1 : 0) * width;
      const y0 = y * width;
      const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
      for (let x = 0; x < width; x++) {
        blurred[y0 + x] = (tmp[ym1 + x] + 2 * tmp[y0 + x] + tmp[yp1 + x]) * 0.25;
      }
    }
  }

  const amount = (clamp(sharpness, 0, 100) / 100) * 1.45;
  const threshold = 2.0; // prevents amplifying subtle flat-area sensor noise
  const maxHalo = 36;

  for (let i = 0; i < pixelCount; i++) {
    const detail = lum[i] - blurred[i];
    const absDetail = detail < 0 ? -detail : detail;
    if (absDetail <= threshold) continue;

    // Smoothly ramp past threshold
    const excess = detail > 0 ? detail - threshold : detail + threshold;
    const delta = clamp(excess * amount, -maxHalo, maxHalo);

    const o = i * 4;
    rgba[o] = clampByte(rgba[o] + delta);
    rgba[o + 1] = clampByte(rgba[o + 1] + delta);
    rgba[o + 2] = clampByte(rgba[o + 2] + delta);
  }
}

/**
 * Full high-quality studio processing pipeline:
 * 1. Edge-preserving denoise (before upscaling so artifacts are not magnified)
 * 2. Separable 2-pass Lanczos-3 super-resolution to target DPI dimensions
 * 3. Smooth tone, color, warmth & vibrance adjustments
 * 4. Luminance-only adaptive Unsharp Mask for crisp print output
 */
export function processPhotoPixels(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  enh: PhotoEnhancement,
): Uint8ClampedArray {
  const upscaleFactor = dstW / Math.max(1, srcW);

  // Subtle automatic pre-denoise when upscaling significantly to avoid amplifying JPEG blocks
  const effectiveDenoise =
    enh.denoise > 0
      ? enh.denoise
      : upscaleFactor >= 1.35
        ? Math.round(Math.min(20, (upscaleFactor - 1) * 12))
        : 0;

  let working: Uint8ClampedArray =
    effectiveDenoise > 0
      ? applyEdgePreservingDenoise(srcRgba, srcW, srcH, effectiveDenoise)
      : new Uint8ClampedArray(srcRgba);

  if (dstW !== srcW || dstH !== srcH) {
    working = lanczos3Resize(working, srcW, srcH, dstW, dstH);
  }

  applyToneAndColor(working, enh);

  // Subtle automatic edge recovery when upscaling so enlarged prints stay crisp
  const autoUpscaleSharpness =
    upscaleFactor > 1.05 ? Math.min(28, (upscaleFactor - 1) * 18) : 0;
  const totalSharpness = clamp(enh.sharpness + autoUpscaleSharpness, 0, 100);

  if (totalSharpness > 0) {
    applyUnsharpMask(working, dstW, dstH, totalSharpness, upscaleFactor);
  }

  return working;
}

// --- PNG pHYs DPI metadata injection ---

let crcTable: Uint32Array | null = null;

function getCrc32Table(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrc32Table();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects or replaces the PNG `pHYs` chunk so external viewers, OS properties,
 * Photoshop, and print labs detect the exact physical DPI (e.g. 300 or 600 DPI).
 */
export function injectPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  // Verify PNG signature (8 bytes) + IHDR chunk (25 bytes) = 33 bytes minimum
  if (
    pngBytes.byteLength < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBytes;
  }

  const safeDpi = Math.max(72, Math.round(dpi));
  const pixelsPerMeter = Math.round(safeDpi / 0.0254);

  // Build pHYs chunk: 4 len + 4 type + 9 data + 4 crc = 21 bytes
  const physChunk = new Uint8Array(21);
  const physView = new DataView(physChunk.buffer);
  physView.setUint32(0, 9, false);
  // "pHYs"
  physChunk[4] = 0x70;
  physChunk[5] = 0x48;
  physChunk[6] = 0x59;
  physChunk[7] = 0x73;
  physView.setUint32(8, pixelsPerMeter, false);
  physView.setUint32(12, pixelsPerMeter, false);
  physChunk[16] = 1; // unit = meter
  const crc = crc32(physChunk.subarray(4, 17));
  physView.setUint32(17, crc, false);

  // Collect chunks, stripping any previous pHYs and inserting ours right after IHDR
  const parts: Uint8Array[] = [pngBytes.subarray(0, 8)];
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  let inserted = false;

  while (offset + 12 <= pngBytes.byteLength) {
    const len = view.getUint32(offset, false);
    const chunkEnd = offset + 12 + len;
    if (chunkEnd > pngBytes.byteLength) {
      return pngBytes;
    }

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );

    if (type !== 'pHYs') {
      parts.push(pngBytes.subarray(offset, chunkEnd));
      if (type === 'IHDR' && !inserted) {
        parts.push(physChunk);
        inserted = true;
      }
    }

    offset = chunkEnd;
  }

  if (!inserted) return pngBytes;

  const totalLen = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  return out;
}

/**
 * Reads physical DPI from a PNG's `pHYs` chunk if present (meter unit).
 */
export function readPngDpi(pngBytes: Uint8Array): number | null {
  if (
    pngBytes.byteLength < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return null;
  }

  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  while (offset + 12 <= pngBytes.byteLength) {
    const len = view.getUint32(offset, false);
    const chunkEnd = offset + 12 + len;
    if (chunkEnd > pngBytes.byteLength) return null;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );

    if (type === 'pHYs' && len === 9) {
      const ppmX = view.getUint32(offset + 8, false);
      const unit = pngBytes[offset + 16];
      if (unit === 1 && ppmX > 0) {
        return Math.round(ppmX * 0.0254);
      }
    }
    offset = chunkEnd;
  }
  return null;
}
