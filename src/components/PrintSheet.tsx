import React from 'react';
import type { SheetOrientation, SlotPhotoState, SlotRect } from '../types';
import {
  computeCardRegions,
  getCardFontSpec,
  isLightColor,
  layoutCardText,
  measureTextInMm,
} from '../utils/cardText';
import {
  buildPreviewCssFilter,
  computeUpscalePlan,
  getEffectiveEnhancement,
  getEnhancementSignature,
  needsPixelProcessing,
} from '../utils/imageProcessor';
import {
  computeCropMarkSegments,
  computePlacement,
  getSheetDimensions,
} from '../utils/layoutMath';

interface PrintSheetProps {
  slots: SlotRect[];
  slotStates: SlotPhotoState[];
  showCropMarks: boolean;
  sheetOrientation?: SheetOrientation;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  slots,
  slotStates,
  showCropMarks,
  sheetOrientation = 'portrait',
}) => {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const cropSegments = showCropMarks ? computeCropMarkSegments(slots, sheetOrientation) : [];

  return (
    <div
      className="print-sheet-root"
      style={{ width: `${sheetW}mm`, height: `${sheetH}mm` }}
      aria-hidden="true"
    >
      <style>{`@page { size: A4 ${sheetOrientation}; margin: 0; }`}</style>
      {slots.map((slot) => {
        const state = slotStates[slot.id];
        if (!state) return null;

        const regions = computeCardRegions(slot, state.cardText);
        if (!state.photo && !regions.hasText) return null;

        let photoNode: React.ReactNode = null;
        if (state.photo) {
          const photo = state.photo;
          const enh = getEffectiveEnhancement(state.enhancement);

          const nativePlacement = computePlacement(
            regions.photoRect.widthMm,
            regions.photoRect.heightMm,
            photo.naturalWidth,
            photo.naturalHeight,
            state.fitMode,
            state.zoom,
            state.panXMm,
            state.panYMm,
            state.rotation,
          );

          const shouldProcess = needsPixelProcessing(
            enh,
            photo.naturalWidth,
            photo.naturalHeight,
            nativePlacement.effectiveDpi,
          );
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
          const useProcessed =
            shouldProcess &&
            state.processedPhoto &&
            state.processedPhoto.signature === expectedSig;

          const displayUrl = useProcessed ? state.processedPhoto!.objectUrl : photo.objectUrl;
          const displayW = useProcessed ? state.processedPhoto!.naturalWidth : photo.naturalWidth;
          const displayH = useProcessed ? state.processedPhoto!.naturalHeight : photo.naturalHeight;

          const placement = useProcessed
            ? computePlacement(
                regions.photoRect.widthMm,
                regions.photoRect.heightMm,
                displayW,
                displayH,
                state.fitMode,
                state.zoom,
                state.panXMm,
                state.panYMm,
                state.rotation,
              )
            : nativePlacement;

          const fallbackCssFilter =
            shouldProcess && !useProcessed ? buildPreviewCssFilter(enh) : 'none';

          photoNode = (
            <div
              className="slot-photo-area"
              style={{
                left: `${regions.photoRect.xMm - slot.xMm}mm`,
                top: `${regions.photoRect.yMm - slot.yMm}mm`,
                width: `${regions.photoRect.widthMm}mm`,
                height: `${regions.photoRect.heightMm}mm`,
              }}
            >
              <img
                src={displayUrl}
                alt=""
                className="photo-img"
                style={{
                  left: `${placement.domRectPct.leftPct}%`,
                  top: `${placement.domRectPct.topPct}%`,
                  width: `${placement.domRectPct.widthPct}%`,
                  height: `${placement.domRectPct.heightPct}%`,
                  transform: `rotate(${state.rotation}deg)`,
                  filter: fallbackCssFilter !== 'none' ? fallbackCssFilter : undefined,
                }}
              />
            </div>
          );
        }

        let cardTextNode: React.ReactNode = null;
        if (regions.hasText && state.cardText) {
          const cardText = state.cardText;
          const vbW = regions.textRect.widthMm * 10;
          const vbH = regions.textRect.heightMm * 10;
          const innerX = (regions.innerTextRect.xMm - regions.textRect.xMm) * 10;
          const innerY = (regions.innerTextRect.yMm - regions.textRect.yMm) * 10;
          const innerW = regions.innerTextRect.widthMm * 10;
          const innerH = regions.innerTextRect.heightMm * 10;

          const fitted = layoutCardText(regions.innerTextRect, cardText);
          const fontSpec = getCardFontSpec(cardText.fontId);
          const fontSizeU = fitted.fontSizeMm * 10;
          const lineHU = fitted.lineHeightMm * 10;
          const totalTextHU = fitted.totalHeightMm * 10;

          let blockTopY = innerY + (innerH - totalTextHU) / 2;
          if (regions.position === 'overlay') {
            if (cardText.overlayAlign === 'top') {
              blockTopY = innerY;
            } else if (cardText.overlayAlign === 'bottom') {
              blockTopY = innerY + innerH - totalTextHU;
            }
          }

          let scrimRect: { x: number; y: number; w: number; h: number; fill: string } | null =
            null;
          if (
            regions.position === 'overlay' &&
            cardText.backdrop &&
            fitted.lines.length > 0
          ) {
            let maxLineU = 0;
            for (const line of fitted.lines) {
              const wU =
                measureTextInMm(line, fontSpec.cssFamily, fitted.fontSizeMm, cardText.fontId) * 10;
              if (wU > maxLineU) maxLineU = wU;
            }
            const padScrimX = Math.min(22, Math.max(0, (innerW - maxLineU) / 2));
            const padScrimY = Math.min(10, Math.max(0, (innerH - totalTextHU) / 2));
            const scrimW = Math.min(innerW, maxLineU + padScrimX * 2);
            const scrimH = Math.min(innerH, totalTextHU + padScrimY * 2);
            const scrimX = clamp(
              innerX + (innerW - scrimW) / 2,
              innerX,
              innerX + innerW - scrimW,
            );
            const scrimY = clamp(blockTopY - padScrimY, innerY, innerY + innerH - scrimH);
            scrimRect = {
              x: scrimX,
              y: scrimY,
              w: scrimW,
              h: scrimH,
              fill: isLightColor(cardText.color)
                ? 'rgba(15, 15, 15, 0.48)'
                : 'rgba(250, 250, 250, 0.74)',
            };
          }

          const centerX = innerX + innerW / 2;
          const clipId = `card-clip-print-${slot.id}`;

          cardTextNode = (
            <div
              className="slot-card-text-layer"
              style={{
                left: `${regions.textRect.xMm - slot.xMm}mm`,
                top: `${regions.textRect.yMm - slot.yMm}mm`,
                width: `${regions.textRect.widthMm}mm`,
                height: `${regions.textRect.heightMm}mm`,
              }}
            >
              <svg
                className="slot-card-text-svg"
                viewBox={`0 0 ${vbW} ${vbH}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <clipPath id={clipId}>
                    <rect x={0} y={0} width={vbW} height={vbH} />
                  </clipPath>
                </defs>
                <g clipPath={`url(#${clipId})`}>
                  {(regions.position === 'above' || regions.position === 'below') && (
                    <rect x={0} y={0} width={vbW} height={vbH} fill="#ffffff" />
                  )}
                  {scrimRect && (
                    <rect
                      x={scrimRect.x}
                      y={scrimRect.y}
                      width={scrimRect.w}
                      height={scrimRect.h}
                      rx={20}
                      ry={20}
                      fill={scrimRect.fill}
                    />
                  )}
                  <text
                    x={centerX}
                    fill={cardText.color}
                    fontFamily={fontSpec.cssFamily}
                    fontSize={fontSizeU}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {fitted.lines.map((line, idx) => (
                      <tspan
                        key={idx}
                        x={centerX}
                        y={blockTopY + (idx + 0.5) * lineHU}
                      >
                        {line || ' '}
                      </tspan>
                    ))}
                  </text>
                </g>
              </svg>
            </div>
          );
        }

        return (
          <div
            key={slot.id}
            className="print-slot"
            style={{
              left: `${slot.xMm}mm`,
              top: `${slot.yMm}mm`,
              width: `${slot.widthMm}mm`,
              height: `${slot.heightMm}mm`,
            }}
          >
            {photoNode}
            {cardTextNode}
          </div>
        );
      })}

      {showCropMarks && cropSegments.length > 0 && (
        <svg
          className="print-crop-marks"
          width={`${sheetW}mm`}
          height={`${sheetH}mm`}
          viewBox={`0 0 ${sheetW} ${sheetH}`}
        >
          {cropSegments.map((seg, idx) => (
            <line
              key={idx}
              x1={seg.x1Mm}
              y1={seg.y1Mm}
              x2={seg.x2Mm}
              y2={seg.y2Mm}
              stroke="#555555"
              strokeWidth={0.25}
              strokeDasharray={seg.dashed ? '2 2' : undefined}
            />
          ))}
        </svg>
      )}
    </div>
  );
};
