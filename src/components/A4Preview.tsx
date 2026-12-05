import React, { useRef, useState } from 'react';
import { Crop, ImagePlus, Move, RotateCcw } from 'lucide-react';
import type { DragMode, SlotPhotoState, SlotRect, SnapGuide } from '../types';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  computeCropMarkSegments,
  computePlacement,
  getDpiStatus,
  snapSlotPosition,
} from '../utils/layoutMath';

interface A4PreviewProps {
  slots: SlotRect[];
  slotStates: [SlotPhotoState, SlotPhotoState];
  selectedSlot: 0 | 1;
  dragMode: DragMode;
  hasCustomPositions: boolean;
  showCropMarks: boolean;
  onSelectSlot: (slotId: 0 | 1) => void;
  onDragModeChange: (mode: DragMode) => void;
  onMoveSlot: (slotId: 0 | 1, xMm: number, yMm: number) => void;
  onResetPositions: () => void;
  onDropFiles: (files: FileList | File[], targetSlot: 0 | 1) => void;
  onPickFile: (slotId: 0 | 1) => void;
  onPanChange: (slotId: 0 | 1, panXMm: number, panYMm: number) => void;
  onZoomChange: (slotId: 0 | 1, zoom: number) => void;
}

interface DragState {
  slotId: 0 | 1;
  mode: DragMode;
  pointerId: number;
  startX: number;
  startY: number;
  startSlotX: number;
  startSlotY: number;
  slotW: number;
  slotH: number;
  startPanX: number;
  startPanY: number;
  mmPerPx: number;
  hasMoved: boolean;
}

function formatCm(mm: number): string {
  return (mm / 10).toFixed(1).replace('.', ',');
}

export const A4Preview: React.FC<A4PreviewProps> = ({
  slots,
  slotStates,
  selectedSlot,
  dragMode,
  hasCustomPositions,
  showCropMarks,
  onSelectSlot,
  onDragModeChange,
  onMoveSlot,
  onResetPositions,
  onDropFiles,
  onPickFile,
  onPanChange,
  onZoomChange,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<0 | 1 | null>(null);
  const [activeGuides, setActiveGuides] = useState<SnapGuide[]>([]);
  const [draggingCoords, setDraggingCoords] = useState<{
    slotId: 0 | 1;
    xMm: number;
    yMm: number;
  } | null>(null);

  const cropSegments = showCropMarks ? computeCropMarkSegments(slots) : [];

  const handlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    slot: SlotRect,
    hasPhoto: boolean,
  ) => {
    onSelectSlot(slot.id);
    if (e.button !== 0) return;
    if (dragMode === 'crop' && !hasPhoto) return;

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const rect = sheetEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    suppressNextClickRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragState({
      slotId: slot.id,
      mode: dragMode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startSlotX: slot.xMm,
      startSlotY: slot.yMm,
      slotW: slot.widthMm,
      slotH: slot.heightMm,
      startPanX: slotStates[slot.id].panXMm,
      startPanY: slotStates[slot.id].panYMm,
      mmPerPx: A4_WIDTH_MM / rect.width,
      hasMoved: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;

    const dxPx = e.clientX - dragState.startX;
    const dyPx = e.clientY - dragState.startY;
    const movedNow = dragState.hasMoved || Math.hypot(dxPx, dyPx) > 4;

    if (!movedNow) return;
    if (!dragState.hasMoved) {
      suppressNextClickRef.current = true;
      setDragState((prev) => (prev ? { ...prev, hasMoved: true } : null));
    }

    const dxMm = dxPx * dragState.mmPerPx;
    const dyMm = dyPx * dragState.mmPerPx;

    if (dragState.mode === 'move') {
      const snapped = snapSlotPosition(
        dragState.slotId,
        dragState.startSlotX + dxMm,
        dragState.startSlotY + dyMm,
        dragState.slotW,
        dragState.slotH,
        slots,
        { disableSnap: e.shiftKey },
      );
      onMoveSlot(dragState.slotId, snapped.xMm, snapped.yMm);
      setActiveGuides(snapped.guides);
      setDraggingCoords({
        slotId: dragState.slotId,
        xMm: snapped.xMm,
        yMm: snapped.yMm,
      });
    } else {
      onPanChange(
        dragState.slotId,
        dragState.startPanX + dxMm,
        dragState.startPanY + dyMm,
      );
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState && e.pointerId === dragState.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragState(null);
      setActiveGuides([]);
      setDraggingCoords(null);
    }
  };

  const handleWheel = (
    e: React.WheelEvent<HTMLDivElement>,
    slotId: 0 | 1,
    hasPhoto: boolean,
  ) => {
    if (!hasPhoto) return;
    e.preventDefault();
    const currentZoom = slotStates[slotId].zoom;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    const nextZoom = Math.min(3, Math.max(1, Number((currentZoom + delta).toFixed(2))));
    onZoomChange(slotId, nextZoom);
  };

  return (
    <div className="preview-stage">
      <div className="a4-mode-bar">
        <div className="mode-switcher" role="group" aria-label="Modo de arraste">
          <button
            type="button"
            className={dragMode === 'move' ? 'active' : ''}
            onClick={() => onDragModeChange('move')}
          >
            <Move size={14} />
            Mover na folha
          </button>
          <button
            type="button"
            className={dragMode === 'crop' ? 'active' : ''}
            onClick={() => onDragModeChange('crop')}
          >
            <Crop size={14} />
            Ajustar corte
          </button>
        </div>

        {hasCustomPositions && (
          <button
            type="button"
            className="reset-positions-btn"
            onClick={onResetPositions}
            title="Voltar ao alinhamento padrão do formato"
          >
            <RotateCcw size={13} />
            Realinhar folha
          </button>
        )}
      </div>

      <div className="a4-sheet-header">
        <span>Folha A4 · 21,0 × 29,7 cm</span>
        <span className="a4-hint">
          {dragMode === 'move'
            ? 'Arraste a foto para qualquer lugar da A4 (segure Shift para movimento livre sem imã)'
            : 'Arraste dentro da foto para ajustar o recorte'}
        </span>
      </div>

      <div ref={sheetRef} className="a4-sheet">
        {slots.map((slot) => {
          const state = slotStates[slot.id];
          const isSelected = selectedSlot === slot.id;
          const isDraggingThis = dragState?.slotId === slot.id && dragState.hasMoved;
          const isDragOver = dragOverSlot === slot.id;
          const photo = state.photo;

          const placement = photo
            ? computePlacement(
                slot.widthMm,
                slot.heightMm,
                photo.naturalWidth,
                photo.naturalHeight,
                state.fitMode,
                state.zoom,
                state.panXMm,
                state.panYMm,
                state.rotation,
              )
            : null;

          const dpiStatus = placement ? getDpiStatus(placement.effectiveDpi) : null;
          const canPan =
            placement !== null && (placement.maxPanX > 0.2 || placement.maxPanY > 0.2);

          return (
            <div
              key={slot.id}
              className={[
                'a4-slot',
                isSelected ? 'is-selected' : '',
                isDraggingThis ? 'is-dragging' : '',
                isDragOver ? 'is-drag-over' : '',
                photo ? 'has-photo' : 'is-empty',
                dragMode === 'move' ? 'mode-move' : canPan ? 'can-pan' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{
                left: `${(slot.xMm / A4_WIDTH_MM) * 100}%`,
                top: `${(slot.yMm / A4_HEIGHT_MM) * 100}%`,
                width: `${(slot.widthMm / A4_WIDTH_MM) * 100}%`,
                height: `${(slot.heightMm / A4_HEIGHT_MM) * 100}%`,
              }}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                onSelectSlot(slot.id);
                if (!photo) {
                  onPickFile(slot.id);
                }
              }}
              onPointerDown={(e) => handlePointerDown(e, slot, Boolean(photo))}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onWheel={(e) => handleWheel(e, slot.id, Boolean(photo))}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverSlot(slot.id);
              }}
              onDragLeave={(e) => {
                e.stopPropagation();
                setDragOverSlot((prev) => (prev === slot.id ? null : prev));
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverSlot(null);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onDropFiles(e.dataTransfer.files, slot.id);
                }
              }}
            >
              {photo && placement ? (
                <>
                  <img
                    src={photo.objectUrl}
                    alt={photo.name}
                    className="photo-img"
                    draggable={false}
                    style={{
                      left: `${placement.domRectPct.leftPct}%`,
                      top: `${placement.domRectPct.topPct}%`,
                      width: `${placement.domRectPct.widthPct}%`,
                      height: `${placement.domRectPct.heightPct}%`,
                      transform: `rotate(${state.rotation}deg)`,
                    }}
                  />
                  <div className="slot-overlay-badges">
                    <span className="slot-dim-pill">
                      {(slot.widthMm / 10).toFixed(1).replace('.0', '')} ×{' '}
                      {(slot.heightMm / 10).toFixed(1).replace('.0', '')} cm
                    </span>
                    {dpiStatus && (
                      <span className={`slot-dpi-pill tier-${dpiStatus.tier}`}>
                        {Math.round(placement.effectiveDpi)} DPI
                      </span>
                    )}
                  </div>
                  {draggingCoords && draggingCoords.slotId === slot.id ? (
                    <div className="slot-coords-pill">
                      X: {formatCm(draggingCoords.xMm)} cm · Y: {formatCm(draggingCoords.yMm)} cm
                    </div>
                  ) : (
                    isSelected && (
                      <div className="slot-pan-hint">
                        {dragMode === 'move' ? <Move size={12} /> : <Crop size={12} />}
                        <span>
                          {dragMode === 'move'
                            ? 'Arraste para mover ou use as setas'
                            : canPan
                              ? 'Arraste para reposicionar corte'
                              : 'Use zoom para ajustar o corte'}
                        </span>
                      </div>
                    )
                  )}
                </>
              ) : (
                <div className="slot-empty-content">
                  <ImagePlus size={26} strokeWidth={1.6} />
                  <strong>{slot.label}</strong>
                  <span>Clique para escolher ou arraste para mover</span>
                </div>
              )}
            </div>
          );
        })}

        {activeGuides.length > 0 && (
          <svg
            className="snap-guides-svg"
            viewBox={`0 0 ${A4_WIDTH_MM} ${A4_HEIGHT_MM}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {activeGuides.map((g, idx) =>
              g.axis === 'x' ? (
                <line
                  key={`x-${idx}`}
                  x1={g.posMm}
                  y1={0}
                  x2={g.posMm}
                  y2={A4_HEIGHT_MM}
                  stroke="#0ea5e9"
                  strokeWidth={0.45}
                  strokeDasharray="2.2 1.8"
                />
              ) : (
                <line
                  key={`y-${idx}`}
                  x1={0}
                  y1={g.posMm}
                  x2={A4_WIDTH_MM}
                  y2={g.posMm}
                  stroke="#0ea5e9"
                  strokeWidth={0.45}
                  strokeDasharray="2.2 1.8"
                />
              ),
            )}
          </svg>
        )}

        {showCropMarks && cropSegments.length > 0 && (
          <svg
            className="crop-marks-svg"
            viewBox={`0 0 ${A4_WIDTH_MM} ${A4_HEIGHT_MM}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {cropSegments.map((seg, idx) => (
              <line
                key={idx}
                x1={seg.x1Mm}
                y1={seg.y1Mm}
                x2={seg.x2Mm}
                y2={seg.y2Mm}
                stroke="#6b7280"
                strokeWidth={0.3}
                strokeDasharray={seg.dashed ? '2 2' : undefined}
              />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
};
