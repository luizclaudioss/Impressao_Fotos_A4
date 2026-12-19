import {
  PDFDocument,
  StandardFonts,
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
} from 'pdf-lib';
import type { LoadedPhoto, SheetOptions, SlotPhotoState, SlotRect } from '../types';
import {
  computeCardRegions,
  getPdfStandardFontForCard,
  isLightColor,
  layoutCardText,
  parseHexRgb,
  renderCardTextToPng,
  sanitizeWinAnsiText,
} from './cardText';
import { exifOrientationToCwDegrees } from './exif';
import {
  computeUpscalePlan,
  getEffectiveEnhancement,
  getEnhancementSignature,
  needsPixelProcessing,
} from './imageProcessor';
import {
  MM_TO_PT,
  computeCropMarkSegments,
  computePdfDrawParams,
  computePlacement,
  getSheetDimensions,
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

  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(options.sheetOrientation);
  const page = pdfDoc.addPage([sheetW * MM_TO_PT, sheetH * MM_TO_PT]);
  const fontCache: Partial<Record<StandardFonts, PDFFont>> = {};

  const getStandardFont = async (fontName: StandardFonts): Promise<PDFFont> => {
    const existing = fontCache[fontName];
    if (existing) return existing;
    const embeddedFont = await pdfDoc.embedFont(fontName);
    fontCache[fontName] = embeddedFont;
    return embeddedFont;
  };

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const state = slotStates[slot.id];
    if (!state) continue;

    const regions = computeCardRegions(slot, state.cardText);
    if (!state.photo && !regions.hasText) continue;

    if (state.photo) {
      const { photo, fitMode, zoom, panXMm, panYMm, rotation } = state;
      const enh = getEffectiveEnhancement(state.enhancement);

      const nativePlacement = computePlacement(
        regions.photoRect.widthMm,
        regions.photoRect.heightMm,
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
          onProgress?.(
            `Processando Foto ${slot.id + 1} em alta resolução (${Math.round(plan.achievedDpi)} DPI)...`,
          );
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
        regions.photoRect.widthMm,
        regions.photoRect.heightMm,
        drawW,
        drawH,
        fitMode,
        zoom,
        panXMm,
        panYMm,
        rotation,
      );

      const drawParams = computePdfDrawParams(
        regions.photoRect,
        placement,
        effectiveExifForPdf,
        rotation,
        options.sheetOrientation,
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

      try {
        page.drawImage(embedded, {
          x: drawParams.drawXPt,
          y: drawParams.drawYPt,
          width: drawParams.dwPt,
          height: drawParams.dhPt,
          rotate: degrees(drawParams.rotateDegPdf),
        });
      } finally {
        page.pushOperators(popGraphicsState());
      }
    }

    if (regions.hasText && state.cardText) {
      const cardText = state.cardText;
      const textXPt = regions.textRect.xMm * MM_TO_PT;
      const textYPt = (sheetH - regions.textRect.yMm - regions.textRect.heightMm) * MM_TO_PT;
      const textWPt = regions.textRect.widthMm * MM_TO_PT;
      const textHPt = regions.textRect.heightMm * MM_TO_PT;

      page.pushOperators(
        pushGraphicsState(),
        rectangle(textXPt, textYPt, textWPt, textHPt),
        clip(),
        endPath(),
      );

      try {
        const textPngBytes = await renderCardTextToPng(
          regions.textRect,
          regions.innerTextRect,
          cardText,
          300,
        );

        if (textPngBytes) {
          const textImg = await pdfDoc.embedPng(textPngBytes);
          page.drawImage(textImg, {
            x: textXPt,
            y: textYPt,
            width: textWPt,
            height: textHPt,
          });
        } else {
          if (regions.position === 'above' || regions.position === 'below') {
            page.drawRectangle({
              x: textXPt,
              y: textYPt,
              width: textWPt,
              height: textHPt,
              color: rgb(1, 1, 1),
            });
          }

          const fitted = layoutCardText(regions.innerTextRect, cardText);
          const fontKey = getPdfStandardFontForCard(cardText.fontId);
          const pdfFont = await getStandardFont(StandardFonts[fontKey]);
          const fontSizePt = fitted.fontSizeMm * MM_TO_PT;

          let blockTopMm =
            regions.innerTextRect.yMm +
            (regions.innerTextRect.heightMm - fitted.totalHeightMm) / 2;
          if (regions.position === 'overlay') {
            if (cardText.overlayAlign === 'top') {
              blockTopMm = regions.innerTextRect.yMm;
            } else if (cardText.overlayAlign === 'bottom') {
              blockTopMm =
                regions.innerTextRect.yMm +
                regions.innerTextRect.heightMm -
                fitted.totalHeightMm;
            }
          }

          const sanitizedLines = fitted.lines.map((line) => sanitizeWinAnsiText(line));

          if (
            regions.position === 'overlay' &&
            cardText.backdrop &&
            sanitizedLines.some((l) => l.length > 0)
          ) {
            let maxLinePt = 0;
            for (const line of sanitizedLines) {
              if (!line) continue;
              const wPt = pdfFont.widthOfTextAtSize(line, fontSizePt);
              if (wPt > maxLinePt) maxLinePt = wPt;
            }
            const maxLineMm = maxLinePt / MM_TO_PT;
            const padScrimX = Math.min(
              2.2,
              Math.max(0, (regions.innerTextRect.widthMm - maxLineMm) / 2),
            );
            const padScrimY = Math.min(
              1.0,
              Math.max(0, (regions.innerTextRect.heightMm - fitted.totalHeightMm) / 2),
            );
            const scrimWMm = Math.min(
              regions.innerTextRect.widthMm,
              maxLineMm + padScrimX * 2,
            );
            const scrimHMm = Math.min(
              regions.innerTextRect.heightMm,
              fitted.totalHeightMm + padScrimY * 2,
            );
            const scrimXMm = Math.max(
              regions.innerTextRect.xMm,
              regions.innerTextRect.xMm + (regions.innerTextRect.widthMm - scrimWMm) / 2,
            );
            const scrimYMm = Math.min(
              regions.innerTextRect.yMm + regions.innerTextRect.heightMm - scrimHMm,
              Math.max(regions.innerTextRect.yMm, blockTopMm - padScrimY),
            );
            const light = isLightColor(cardText.color);
            page.drawRectangle({
              x: scrimXMm * MM_TO_PT,
              y: (sheetH - scrimYMm - scrimHMm) * MM_TO_PT,
              width: scrimWMm * MM_TO_PT,
              height: scrimHMm * MM_TO_PT,
              color: light ? rgb(15 / 255, 15 / 255, 15 / 255) : rgb(250 / 255, 250 / 255, 250 / 255),
              opacity: light ? 0.48 : 0.74,
            });
          }

          const { r, g, b } = parseHexRgb(cardText.color);
          const textColor = rgb(r / 255, g / 255, b / 255);
          const centerXPt =
            (regions.innerTextRect.xMm + regions.innerTextRect.widthMm / 2) * MM_TO_PT;

          for (let idx = 0; idx < sanitizedLines.length; idx++) {
            const safeLine = sanitizedLines[idx];
            if (!safeLine) continue;
            const lineWPt = pdfFont.widthOfTextAtSize(safeLine, fontSizePt);
            const lineCenterMm = blockTopMm + (idx + 0.5) * fitted.lineHeightMm;
            const lineYPt = (sheetH - lineCenterMm) * MM_TO_PT - fontSizePt * 0.32;
            page.drawText(safeLine, {
              x: centerXPt - lineWPt / 2,
              y: lineYPt,
              size: fontSizePt,
              font: pdfFont,
              color: textColor,
            });
          }
        }
      } finally {
        page.pushOperators(popGraphicsState());
      }
    }
  }

  if (options.showCropMarks) {
    const segments = computeCropMarkSegments(slots, options.sheetOrientation);
    const markColor = rgb(0.45, 0.45, 0.45);

    for (const seg of segments) {
      page.drawLine({
        start: {
          x: seg.x1Mm * MM_TO_PT,
          y: (sheetH - seg.y1Mm) * MM_TO_PT,
        },
        end: {
          x: seg.x2Mm * MM_TO_PT,
          y: (sheetH - seg.y2Mm) * MM_TO_PT,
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
