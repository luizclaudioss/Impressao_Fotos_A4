import type { PhotoEnhancement } from '../types';
import { processPhotoPixels } from '../utils/imageProcessor';

interface ProcessRequest {
  id: number;
  buffer: ArrayBuffer;
  srcW: number;
  srcH: number;
  dstW: number;
  dstH: number;
  enhancement: PhotoEnhancement;
}

interface ProcessResponse {
  id: number;
  buffer?: ArrayBuffer;
  dstW: number;
  dstH: number;
  error?: string;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ProcessRequest>) => void) | null;
  postMessage: (message: ProcessResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<ProcessRequest>) => {
  const { id, buffer, srcW, srcH, dstW, dstH, enhancement } = event.data;
  try {
    const src = new Uint8ClampedArray(buffer);
    const result = processPhotoPixels(src, srcW, srcH, dstW, dstH, enhancement);
    const outBuffer = result.buffer as ArrayBuffer;
    const response: ProcessResponse = {
      id,
      buffer: outBuffer,
      dstW,
      dstH,
    };
    workerScope.postMessage(response, [outBuffer]);
  } catch (err) {
    const response: ProcessResponse = {
      id,
      dstW,
      dstH,
      error: err instanceof Error ? err.message : 'Erro ao processar imagem.',
    };
    workerScope.postMessage(response);
  }
};
