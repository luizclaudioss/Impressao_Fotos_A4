import React from 'react';
import type { SlotPhotoState, SlotRect } from '../types';
import {
  buildPreviewCssFilter,
  computeUpscalePlan,
  getEffectiveEnhancement,
  getEnhancementSignature,
  needsPixelProcessing,
} from '../utils/imageProcessor';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  computeCropMarkSegments,
  computePlacement,
} from '../utils/layoutMath';

interface PrintSheetProps {
  slots: SlotRect[];
  slotStates: SlotPhotoState[];
  showCropMarks: boolean;
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  slots,
  slotStates,
  showCropMarks,
}) => {
  const cropSegments = showCropMarks ? computeCropMarkSegments(slots) : [];

  return (
    <div className="print-sheet-root" aria-hidden="true">
      {slots.map((slot) => {
        const state = slotStates[slot.id];
        if (!state || !state.photo) return null;
        const photo = state.photo;
        const enh = getEffectiveEnhancement(state.enhancement);

        const nativePlacement = computePlacement(
          slot.widthMm,
          slot.heightMm,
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
              slot.widthMm,
              slot.heightMm,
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
      })}

      {showCropMarks && cropSegments.length > 0 && (
        <svg
          className="print-crop-marks"
          width={`${A4_WIDTH_MM}mm`}
          height={`${A4_HEIGHT_MM}mm`}
          viewBox={`0 0 ${A4_WIDTH_MM} ${A4_HEIGHT_MM}`}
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
