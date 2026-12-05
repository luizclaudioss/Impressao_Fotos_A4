import React from 'react';
import type { SlotPhotoState, SlotRect } from '../types';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  computeCropMarkSegments,
  computePlacement,
} from '../utils/layoutMath';

interface PrintSheetProps {
  slots: SlotRect[];
  slotStates: [SlotPhotoState, SlotPhotoState];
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
        const photo = state.photo;
        if (!photo) return null;

        const placement = computePlacement(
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
              src={photo.objectUrl}
              alt=""
              className="photo-img"
              style={{
                left: `${placement.domRectPct.leftPct}%`,
                top: `${placement.domRectPct.topPct}%`,
                width: `${placement.domRectPct.widthPct}%`,
                height: `${placement.domRectPct.heightPct}%`,
                transform: `rotate(${state.rotation}deg)`,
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
