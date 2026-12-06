import {
  PDFDocument,
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
} from 'pdf-lib';
import type { LoadedPhoto, SheetOptions, SlotPhotoState, SlotRect } from '../types';
import { exifOrientationToCwDegrees } from './exif';
import {
  computeUpscalePlan,
  getEffectiveEnhancement,
  getEnhancementSignature,
  needsPixelProcessing,
} from './imageProcessor';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  MM_TO_PT,
  computeCropMarkSegments,
  computePdfDrawParams,
  computePlacement,
} from './layoutMath';
import { processPhotoToLosslessPng } from './photoPipeline';

async function rasterizeToLosslessPng(photo: LoadedPhoto): Promise<Uint8Array> {
  const img = new Image();
  img.decoding = 'async';

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`Não foi possível decodificar a imagem "${photo.name}".`));
    img.src = photo.objectUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = photo.naturalWidth;
  canvas.height = photo.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para converter a imagem.');
  }
  ctx.drawImage(img, 0, 0, photo.naturalWidth, photo.naturalHeight);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao gerar PNG sem perdas.'))),
      'image/png',
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function generateA4Pdf(
  slots: SlotRect[],
  slotStates: SlotPhotoState[],
  options: SheetOptions,
  onProgress?: (message: string) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('FotoPrint A4 — Impressão Fotográfica Profissional');
  pdfDoc.setCreator('FotoPrint A4 Studio');

  const page = pdfDoc.addPage([A4_WIDTH_MM * MM_TO_PT, A4_HEIGHT_MM * MM_TO_PT]);

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const state = slotStates[slot.id];
    if (!state || !state.photo) continue;

    const { photo, fitMode, zoom, panXMm, panYMm, rotation } = state;
    const enh = getEffectiveEnhancement(state.enhancement);

    const nativePlacement = computePlacement(
      slot.widthMm,
      slot.heightMm,
      photo.naturalWidth,
      photo.naturalHeight,
      fitMode,
      zoom,
      panXMm,
      panYMm,
      rotation,
    );

    const shouldProcess = needsPixelProcessing(
      enh,
      photo.naturalWidth,
      photo.naturalHeight,
      nativePlacement.effectiveDpi,
    );

    let embedded;
    let effectiveExifForPdf = 1;
    let drawW = photo.naturalWidth;
    let drawH = photo.naturalHeight;

    if (shouldProcess) {
      const plan = computeUpscalePlan(
        photo.naturalWidth,
        photo.naturalHeight,
        nativePlacement.effectiveDpi,
        enh.targetDpi,
      );
      const expectedSig = getEnhancementSignature(
        photo.objectUrl,
        enh,
        plan.dstW,
        plan.dstH,
      );

      let processed =
        state.processedPhoto && state.processedPhoto.signature === expectedSig
          ? state.processedPhoto
          : null;
      let createdTemp = false;

      if (!processed) {
        onProgress?.(`Processando Foto ${slot.id + 1} em alta resolução (${Math.round(plan.achievedDpi)} DPI)...`);
        processed = await processPhotoToLosslessPng(
          photo,
          enh,
          nativePlacement.effectiveDpi,
        );
        createdTemp = true;
      }

      try {
        const pngBytes = await processed.file.arrayBuffer();
        embedded = await pdfDoc.embedPng(pngBytes);
        effectiveExifForPdf = 1;
        drawW = processed.naturalWidth;
        drawH = processed.naturalHeight;
      } finally {
        if (createdTemp) {
          URL.revokeObjectURL(processed.objectUrl);
        }
      }
    } else {
      const bytes = await photo.file.arrayBuffer();

      const isJpeg =
        photo.mimeType === 'image/jpeg' ||
        photo.mimeType === 'image/jpg' ||
        /\.(jpe?g)$/i.test(photo.name);
      const isPng = photo.mimeType === 'image/png' || /\.png$/i.test(photo.name);
      const exifCw = exifOrientationToCwDegrees(photo.exifOrientation);

      if (isJpeg && exifCw !== null) {
        embedded = await pdfDoc.embedJpg(bytes);
        effectiveExifForPdf = photo.exifOrientation;
      } else if (isPng) {
        embedded = await pdfDoc.embedPng(bytes);
        effectiveExifForPdf = 1;
      } else {
        const pngBytes = await rasterizeToLosslessPng(photo);
        embedded = await pdfDoc.embedPng(pngBytes);
        effectiveExifForPdf = 1;
      }
    }

    const placement = computePlacement(
      slot.widthMm,
      slot.heightMm,
      drawW,
      drawH,
      fitMode,
      zoom,
      panXMm,
      panYMm,
      rotation,
    );

    const drawParams = computePdfDrawParams(
      slot,
      placement,
      effectiveExifForPdf,
      rotation,
    );

    page.pushOperators(
      pushGraphicsState(),
      rectangle(
        drawParams.slotXPt,
        drawParams.slotYPt,
        drawParams.slotWPt,
        drawParams.slotHPt,
      ),
      clip(),
      endPath(),
    );

    page.drawImage(embedded, {
      x: drawParams.drawXPt,
      y: drawParams.drawYPt,
      width: drawParams.dwPt,
      height: drawParams.dhPt,
      rotate: degrees(drawParams.rotateDegPdf),
    });

    page.pushOperators(popGraphicsState());
  }

  if (options.showCropMarks) {
    const segments = computeCropMarkSegments(slots);
    const markColor = rgb(0.45, 0.45, 0.45);

    for (const seg of segments) {
      page.drawLine({
        start: {
          x: seg.x1Mm * MM_TO_PT,
          y: (A4_HEIGHT_MM - seg.y1Mm) * MM_TO_PT,
        },
        end: {
          x: seg.x2Mm * MM_TO_PT,
          y: (A4_HEIGHT_MM - seg.y2Mm) * MM_TO_PT,
        },
        thickness: seg.dashed ? 0.4 : 0.35,
        color: markColor,
        dashArray: seg.dashed ? [3, 3] : undefined,
        opacity: seg.dashed ? 0.7 : 0.9,
      });
    }
  }

  return pdfDoc.save();
}

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
