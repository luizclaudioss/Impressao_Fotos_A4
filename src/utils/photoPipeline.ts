import type { LoadedPhoto, PhotoEnhancement, ProcessedPhoto } from '../types';
import {
  analyzeImageAutoEnhance,
  computeUpscalePlan,
  getEnhancementSignature,
  injectPngDpi,
  processPhotoPixels,
} from './imageProcessor';

let sharedWorker: Worker | null = null;
let workerFailed = false;
let nextJobId = 1;
const pendingJobs = new Map<
  number,
  {
    resolve: (rgba: Uint8ClampedArray) => void;
    reject: (err: Error) => void;
  }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (!sharedWorker) {
    try {
      sharedWorker = new Worker(
        new URL('../workers/imageProcessor.worker.ts', import.meta.url),
        { type: 'module' },
      );
      sharedWorker.onmessage = (event: MessageEvent<{
        id: number;
        buffer?: ArrayBuffer;
        error?: string;
      }>) => {
        const { id, buffer, error } = event.data;
        const job = pendingJobs.get(id);
        if (!job) return;
        pendingJobs.delete(id);
        if (error || !buffer) {
          job.reject(new Error(error || 'Falha no processamento da imagem.'));
        } else {
          job.resolve(new Uint8ClampedArray(buffer));
        }
      };
      sharedWorker.onerror = () => {
        workerFailed = true;
        sharedWorker?.terminate();
        sharedWorker = null;
        for (const [, job] of pendingJobs) {
          job.reject(new Error('Worker indisponível'));
        }
        pendingJobs.clear();
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return sharedWorker;
}

async function runPixelPipeline(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  enhancement: PhotoEnhancement,
): Promise<Uint8ClampedArray> {
  const worker = getWorker();
  if (worker) {
    try {
      const copy = new Uint8ClampedArray(srcRgba);
      const id = nextJobId++;
      return await new Promise<Uint8ClampedArray>((resolve, reject) => {
        pendingJobs.set(id, { resolve, reject });
        worker.postMessage(
          {
            id,
            buffer: copy.buffer,
            srcW,
            srcH,
            dstW,
            dstH,
            enhancement,
          },
          [copy.buffer],
        );
      });
    } catch {
      // Fallback gracefully to main thread
    }
  }

  return processPhotoPixels(srcRgba, srcW, srcH, dstW, dstH, enhancement);
}

async function decodePhotoToImage(photo: LoadedPhoto): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`Não foi possível decodificar a imagem "${photo.name}".`));
    img.src = photo.objectUrl;
  });
  return img;
}

/**
 * Fast histogram & color analysis on a downsampled copy (<15ms) to compute
 * natural Auto-Enhance studio values.
 */
export async function analyzePhotoForAutoEnhance(
  photo: LoadedPhoto,
): Promise<Omit<PhotoEnhancement, 'preset' | 'targetDpi'>> {
  const img = await decodePhotoToImage(photo);
  const maxDim = 480;
  const scale = Math.min(1, maxDim / Math.max(photo.naturalWidth, photo.naturalHeight));
  const w = Math.max(1, Math.round(photo.naturalWidth * scale));
  const h = Math.max(1, Math.round(photo.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para analisar a foto.');
  }
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return analyzeImageAutoEnhance(imageData.data, w, h);
}

/**
 * Runs the full lossless enhancement & Lanczos-3 DPI upscaling pipeline,
 * returning a lossless PNG File with embedded physical DPI (pHYs chunk).
 */
export async function processPhotoToLosslessPng(
  photo: LoadedPhoto,
  enhancement: PhotoEnhancement,
  currentNativeDpi: number,
): Promise<ProcessedPhoto> {
  const plan = computeUpscalePlan(
    photo.naturalWidth,
    photo.naturalHeight,
    currentNativeDpi,
    enhancement.targetDpi,
  );
  const signature = getEnhancementSignature(
    photo.objectUrl,
    enhancement,
    plan.dstW,
    plan.dstH,
  );

  const img = await decodePhotoToImage(photo);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = photo.naturalWidth;
  srcCanvas.height = photo.naturalHeight;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) {
    throw new Error('Contexto 2D indisponível para processar a imagem.');
  }
  srcCtx.drawImage(img, 0, 0, photo.naturalWidth, photo.naturalHeight);
  const srcData = srcCtx.getImageData(0, 0, photo.naturalWidth, photo.naturalHeight);

  const processedRgba = await runPixelPipeline(
    srcData.data,
    photo.naturalWidth,
    photo.naturalHeight,
    plan.dstW,
    plan.dstH,
    enhancement,
  );

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = plan.dstW;
  dstCanvas.height = plan.dstH;
  const dstCtx = dstCanvas.getContext('2d');
  if (!dstCtx) {
    throw new Error('Contexto 2D indisponível para gerar a imagem final.');
  }
  const outImageData = new ImageData(
    new Uint8ClampedArray(processedRgba.buffer as ArrayBuffer),
    plan.dstW,
    plan.dstH,
  );
  dstCtx.putImageData(outImageData, 0, 0);

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    dstCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao codificar PNG sem perdas.'))),
      'image/png',
    );
  });

  const targetDpiNum = Math.round(plan.achievedDpi);
  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
  const bytesWithDpi = injectPngDpi(rawBytes, targetDpiNum);

  const baseName = photo.name.replace(/\.[^.]+$/, '');
  const suffix = plan.factor > 1.02 ? `-${targetDpiNum}dpi` : '-melhorada';
  const outName = `${baseName}${suffix}.png`;
  const outFile = new File([bytesWithDpi as BlobPart], outName, { type: 'image/png' });
  const objectUrl = URL.createObjectURL(outFile);

  return {
    file: outFile,
    objectUrl,
    naturalWidth: plan.dstW,
    naturalHeight: plan.dstH,
    targetDpi: enhancement.targetDpi === 'native' ? targetDpiNum : enhancement.targetDpi,
    achievedDpi: plan.achievedDpi,
    upscaleFactor: plan.factor,
    signature,
  };
}

export function downloadBlobFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
