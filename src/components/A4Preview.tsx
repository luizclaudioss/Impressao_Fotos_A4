import React, { useRef, useState } from 'react';
import {
  Crop,
  Eye,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Move,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  DragMode,
  ResizeHandle,
  SheetOrientation,
  SlotPhotoState,
  SlotRect,
  SnapGuide,
} from '../types';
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
  MIN_SLOT_SIZE_MM,
  computeCropMarkSegments,
  computePlacement,
  getDpiStatus,
  getSheetDimensions,
  snapSlotPosition,
} from '../utils/layoutMath';

interface A4PreviewProps {
  slots: SlotRect[];
  slotStates: SlotPhotoState[];
  selectedSlot: number;
  dragMode: DragMode;
  hasCustomPositions: boolean;
  showCropMarks: boolean;
  showRulers: boolean;
  sheetOrientation?: SheetOrientation;
  onSelectSlot: (slotId: number) => void;
  onDragModeChange: (mode: DragMode) => void;
  onMoveSlot: (slotId: number, xMm: number, yMm: number) => void;
  onResizeSlot: (
    slotId: number,
    xMm: number,
    yMm: number,
    widthMm: number,
    heightMm: number,
  ) => void;
  onAutoPackSlots: () => void;
  onResetPositions: () => void;
  onDropFiles: (files: FileList | File[], targetSlot: number) => void;
  onPickFile: (slotId: number) => void;
  onPanChange: (slotId: number, panXMm: number, panYMm: number) => void;
  onZoomChange: (slotId: number, zoom: number) => void;
}

interface DragState {
  slotId: number;
  kind: 'move' | 'crop' | 'resize';
  handle?: ResizeHandle;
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

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export const A4Preview: React.FC<A4PreviewProps> = ({
  slots,
  slotStates,
  selectedSlot,
  dragMode,
  hasCustomPositions,
  showCropMarks,
  showRulers,
  sheetOrientation = 'portrait',
  onSelectSlot,
  onDragModeChange,
  onMoveSlot,
  onResizeSlot,
  onAutoPackSlots,
  onResetPositions,
  onDropFiles,
  onPickFile,
  onPanChange,
  onZoomChange,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [activeGuides, setActiveGuides] = useState<SnapGuide[]>([]);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [liveHud, setLiveHud] = useState<{
    slotId: number;
    text: string;
  } | null>(null);

  const isLandscape = sheetOrientation === 'landscape';
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const cropSegments = showCropMarks ? computeCropMarkSegments(slots, sheetOrientation) : [];

  const activeSlotObj = slots[selectedSlot] ?? slots[0];
  const activeSlotState = activeSlotObj ? slotStates[activeSlotObj.id] : undefined;
  const activeHasEnhancements = (() => {
    if (!activeSlotObj || !activeSlotState?.photo) return false;
    const enh = getEffectiveEnhancement(activeSlotState.enhancement);
    const regions = computeCardRegions(activeSlotObj, activeSlotState.cardText);
    const p = computePlacement(
      regions.photoRect.widthMm,
      regions.photoRect.heightMm,
      activeSlotState.photo.naturalWidth,
      activeSlotState.photo.naturalHeight,
      activeSlotState.fitMode,
      activeSlotState.zoom,
      activeSlotState.panXMm,
      activeSlotState.panYMm,
      activeSlotState.rotation,
    );
    return needsPixelProcessing(
      enh,
      activeSlotState.photo.naturalWidth,
      activeSlotState.photo.naturalHeight,
      p.effectiveDpi,
    );
  })();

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
    const st = slotStates[slot.id];
    setDragState({
      slotId: slot.id,
      kind: dragMode,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startSlotX: slot.xMm,
      startSlotY: slot.yMm,
      slotW: slot.widthMm,
      slotH: slot.heightMm,
      startPanX: st?.panXMm ?? 0,
      startPanY: st?.panYMm ?? 0,
      mmPerPx: sheetW / rect.width,
      hasMoved: false,
    });
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    slot: SlotRect,
    handle: ResizeHandle,
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    onSelectSlot(slot.id);

    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const rect = sheetEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    suppressNextClickRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st = slotStates[slot.id];
    setDragState({
      slotId: slot.id,
      kind: 'resize',
      handle,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startSlotX: slot.xMm,
      startSlotY: slot.yMm,
      slotW: slot.widthMm,
      slotH: slot.heightMm,
      startPanX: st?.panXMm ?? 0,
      startPanY: st?.panYMm ?? 0,
      mmPerPx: sheetW / rect.width,
      hasMoved: true,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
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

    if (dragState.kind === 'resize' && dragState.handle) {
      const { startSlotX, startSlotY, slotW, slotH, handle } = dragState;
      const rightEdge = startSlotX + slotW;
      const bottomEdge = startSlotY + slotH;

      let newX = startSlotX;
      let newY = startSlotY;
      let newW = slotW;
      let newH = slotH;

      if (handle === 'se' || handle === 'ne') {
        newW = clamp(slotW + dxMm, MIN_SLOT_SIZE_MM, sheetW - startSlotX);
      } else {
        const clampedX = clamp(startSlotX + dxMm, 0, rightEdge - MIN_SLOT_SIZE_MM);
        newX = clampedX;
        newW = rightEdge - clampedX;
      }

      if (handle === 'se' || handle === 'sw') {
        newH = clamp(slotH + dyMm, MIN_SLOT_SIZE_MM, sheetH - startSlotY);
      } else {
        const clampedY = clamp(startSlotY + dyMm, 0, bottomEdge - MIN_SLOT_SIZE_MM);
        newY = clampedY;
        newH = bottomEdge - clampedY;
      }

      // Shift locks original aspect ratio while resizing
      if (e.shiftKey && slotW > 0 && slotH > 0) {
        const aspect = slotW / slotH;
        const proposedH = newW / aspect;
        if (handle === 'se' || handle === 'sw') {
          newH = clamp(proposedH, MIN_SLOT_SIZE_MM, sheetH - newY);
          newW = clamp(newH * aspect, MIN_SLOT_SIZE_MM, sheetW - newX);
        } else {
          const maxH = bottomEdge;
          newH = clamp(proposedH, MIN_SLOT_SIZE_MM, maxH);
          newY = bottomEdge - newH;
          newW = clamp(newH * aspect, MIN_SLOT_SIZE_MM, sheetW - newX);
        }
        if (handle === 'nw' || handle === 'sw') {
          newX = clamp(rightEdge - newW, 0, rightEdge - MIN_SLOT_SIZE_MM);
        }
      }

      // Round to 1 mm increments unless Alt is held
      const snapStep = e.altKey ? 0.1 : 1;
      newW = Math.round(newW / snapStep) * snapStep;
      newH = Math.round(newH / snapStep) * snapStep;
      newX = clamp(Math.round(newX / snapStep) * snapStep, 0, sheetW - newW);
      newY = clamp(Math.round(newY / snapStep) * snapStep, 0, sheetH - newH);

      onResizeSlot(dragState.slotId, newX, newY, newW, newH);
      setLiveHud({
        slotId: dragState.slotId,
        text: `${formatCm(newW)} × ${formatCm(newH)} cm`,
      });
      return;
    }

    if (dragState.kind === 'move') {
      const snapped = snapSlotPosition(
        dragState.slotId,
        dragState.startSlotX + dxMm,
        dragState.startSlotY + dyMm,
        dragState.slotW,
        dragState.slotH,
        slots,
        { disableSnap: e.shiftKey, sheetOrientation },
      );
      onMoveSlot(dragState.slotId, snapped.xMm, snapped.yMm);
      setActiveGuides(snapped.guides);
      setLiveHud({
        slotId: dragState.slotId,
        text: `X: ${formatCm(snapped.xMm)} cm · Y: ${formatCm(snapped.yMm)} cm`,
      });
    } else {
      onPanChange(
        dragState.slotId,
        dragState.startPanX + dxMm,
        dragState.startPanY + dyMm,
      );
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragState && e.pointerId === dragState.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragState(null);
      setActiveGuides([]);
      setLiveHud(null);
    }
  };

  const handleWheel = (
    e: React.WheelEvent<HTMLDivElement>,
    slotId: number,
    hasPhoto: boolean,
  ) => {
    if (!hasPhoto) return;
    e.preventDefault();
    const currentZoom = slotStates[slotId]?.zoom ?? 1;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    const nextZoom = Math.min(3, Math.max(1, Number((currentZoom + delta).toFixed(2))));
    onZoomChange(slotId, nextZoom);
  };

  const xTicks = Array.from({ length: Math.floor(sheetW / 10) + 1 }, (_, i) => i * 10);
  const yTicks = Array.from({ length: Math.floor(sheetH / 10) + 1 }, (_, i) => i * 10);

  return (
    <div className="preview-stage">
      <div className={`a4-mode-bar ${isLandscape ? 'is-landscape' : ''}`}>
        <div className="mode-switcher" role="group" aria-label="Modo de interação">
          <button
            type="button"
            className={dragMode === 'move' ? 'active' : ''}
            onClick={() => onDragModeChange('move')}
          >
            <Move size={14} />
            Mover / Redimensionar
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

        <div className="mode-bar-actions">
          {activeHasEnhancements && (
            <button
              type="button"
              className={`compare-btn ${compareOriginal ? 'active' : ''}`}
              onPointerDown={() => setCompareOriginal(true)}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              onClick={() => setCompareOriginal((v) => !v)}
              title="Compare a foto melhorada com o arquivo original"
            >
              <Eye size={13} />
              {compareOriginal ? 'Vendo Original' : 'Antes / Depois'}
            </button>
          )}

          {slots.length > 1 && (
            <button
              type="button"
              className="reset-positions-btn"
              onClick={onAutoPackSlots}
              title="Organizar todos os moldes automaticamente sem sobreposição"
            >
              <LayoutGrid size={13} />
              Organizar
            </button>
          )}

          {hasCustomPositions && (
            <button
              type="button"
              className="reset-positions-btn"
              onClick={onResetPositions}
              title="Voltar ao alinhamento e medidas padrão do formato"
            >
              <RotateCcw size={13} />
              Resetar folha
            </button>
          )}
        </div>
      </div>

      <div className={`a4-sheet-header ${isLandscape ? 'is-landscape' : ''}`}>
        <span>
          {isLandscape
            ? 'Folha A4 Horizontal · 29,7 × 21,0 cm'
            : 'Folha A4 · 21,0 × 29,7 cm'}{' '}
          · {slots.length} {slots.length === 1 ? 'espaço' : 'espaços'}
        </span>
        <span className="a4-hint">
          {dragMode === 'move'
            ? 'Arraste para mover, puxe os cantos para redimensionar (Shift trava proporção)'
            : 'Arraste dentro da foto para ajustar o recorte · Roda do mouse aplica zoom'}
        </span>
      </div>

      <div
        className={`a4-ruler-frame ${showRulers ? 'with-rulers' : ''} ${isLandscape ? 'is-landscape' : ''}`}
      >
        {showRulers && (
          <>
            <div className="ruler-corner" aria-hidden="true">
              cm
            </div>
            <div className="ruler-top" aria-hidden="true">
              {xTicks.map((mm) => (
                <div
                  key={mm}
                  className="ruler-tick-x"
                  style={{ left: `${(mm / sheetW) * 100}%` }}
                >
                  {mm % 20 === 0 && mm < sheetW && <span>{mm / 10}</span>}
                </div>
              ))}
            </div>
            <div className="ruler-left" aria-hidden="true">
              {yTicks.map((mm) => (
                <div
                  key={mm}
                  className="ruler-tick-y"
                  style={{ top: `${(mm / sheetH) * 100}%` }}
                >
                  {mm % 20 === 0 && mm < sheetH && <span>{mm / 10}</span>}
                </div>
              ))}
            </div>
          </>
        )}

        <div ref={sheetRef} className={`a4-sheet ${isLandscape ? 'is-landscape' : ''}`}>
          {slots.map((slot) => {
            const state = slotStates[slot.id];
            const isSelected = selectedSlot === slot.id;
            const isDraggingThis = dragState?.slotId === slot.id && dragState.hasMoved;
            const isDragOver = dragOverSlot === slot.id;
            const photo = state?.photo ?? null;
            const cardText = state?.cardText;
            const regions = computeCardRegions(slot, cardText);
            const isSmallSlot = slot.widthMm < 65 || slot.heightMm < 55;

            const enh = getEffectiveEnhancement(state?.enhancement);
            const nativePlacement = photo
              ? computePlacement(
                  regions.photoRect.widthMm,
                  regions.photoRect.heightMm,
                  photo.naturalWidth,
                  photo.naturalHeight,
                  state.fitMode,
                  state.zoom,
                  state.panXMm,
                  state.panYMm,
                  state.rotation,
                )
              : null;

            const shouldProcess =
              photo && nativePlacement
                ? needsPixelProcessing(
                    enh,
                    photo.naturalWidth,
                    photo.naturalHeight,
                    nativePlacement.effectiveDpi,
                  )
                : false;

            const plan =
              photo && nativePlacement
                ? computeUpscalePlan(
                    photo.naturalWidth,
                    photo.naturalHeight,
                    nativePlacement.effectiveDpi,
                    enh.targetDpi,
                  )
                : null;

            const expectedSig =
              photo && plan
                ? getEnhancementSignature(photo.objectUrl, enh, plan.dstW, plan.dstH)
                : '';

            const hasFreshProcessed = Boolean(
              shouldProcess &&
                state?.processedPhoto &&
                state.processedPhoto.signature === expectedSig,
            );

            const showOriginalNow = compareOriginal && isSelected;
            const useProcessedVisual = !showOriginalNow && hasFreshProcessed;

            const displayUrl = photo
              ? useProcessedVisual
                ? state.processedPhoto!.objectUrl
                : photo.objectUrl
              : '';

            const placement =
              photo && nativePlacement
                ? useProcessedVisual
                  ? computePlacement(
                      regions.photoRect.widthMm,
                      regions.photoRect.heightMm,
                      state.processedPhoto!.naturalWidth,
                      state.processedPhoto!.naturalHeight,
                      state.fitMode,
                      state.zoom,
                      state.panXMm,
                      state.panYMm,
                      state.rotation,
                    )
                  : nativePlacement
                : null;

            const cssFilter =
              !showOriginalNow && shouldProcess && !useProcessedVisual
                ? buildPreviewCssFilter(enh)
                : 'none';

            const displayedDpi =
              showOriginalNow || !plan
                ? (nativePlacement?.effectiveDpi ?? 0)
                : plan.achievedDpi;
            const isUpscaled =
              !showOriginalNow && plan !== null && plan.factor > 1.03;

            const dpiStatus = placement ? getDpiStatus(displayedDpi) : null;
            const canPan =
              placement !== null && (placement.maxPanX > 0.2 || placement.maxPanY > 0.2);

            const photoAreaStyle: React.CSSProperties = {
              left: `${((regions.photoRect.xMm - slot.xMm) / slot.widthMm) * 100}%`,
              top: `${((regions.photoRect.yMm - slot.yMm) / slot.heightMm) * 100}%`,
              width: `${(regions.photoRect.widthMm / slot.widthMm) * 100}%`,
              height: `${(regions.photoRect.heightMm / slot.heightMm) * 100}%`,
            };

            const renderCardTextLayer = () => {
              if (!regions.hasText || !cardText) return null;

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
                    measureTextInMm(line, fontSpec.cssFamily, fitted.fontSizeMm, cardText.fontId) *
                    10;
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
                const scrimY = clamp(
                  blockTopY - padScrimY,
                  innerY,
                  innerY + innerH - scrimH,
                );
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
              const clipId = `card-clip-preview-${slot.id}`;

              return (
                <div
                  className="slot-card-text-layer"
                  style={{
                    left: `${((regions.textRect.xMm - slot.xMm) / slot.widthMm) * 100}%`,
                    top: `${((regions.textRect.yMm - slot.yMm) / slot.heightMm) * 100}%`,
                    width: `${(regions.textRect.widthMm / slot.widthMm) * 100}%`,
                    height: `${(regions.textRect.heightMm / slot.heightMm) * 100}%`,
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
            };

            return (
              <div
                key={slot.id}
                className={[
                  'a4-slot',
                  isSelected ? 'is-selected' : '',
                  isDraggingThis ? 'is-dragging' : '',
                  isDragOver ? 'is-drag-over' : '',
                  isSmallSlot ? 'is-compact' : '',
                  photo ? 'has-photo' : 'is-empty',
                  dragMode === 'move' ? 'mode-move' : canPan ? 'can-pan' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  left: `${(slot.xMm / sheetW) * 100}%`,
                  top: `${(slot.yMm / sheetH) * 100}%`,
                  width: `${(slot.widthMm / sheetW) * 100}%`,
                  height: `${(slot.heightMm / sheetH) * 100}%`,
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
                <div className="slot-photo-area" style={photoAreaStyle}>
                  {photo && placement ? (
                    <>
                      <img
                        src={displayUrl}
                        alt={photo.name}
                        className="photo-img"
                        draggable={false}
                        style={{
                          left: `${placement.domRectPct.leftPct}%`,
                          top: `${placement.domRectPct.topPct}%`,
                          width: `${placement.domRectPct.widthPct}%`,
                          height: `${placement.domRectPct.heightPct}%`,
                          transform: `rotate(${state.rotation}deg)`,
                          filter: cssFilter !== 'none' ? cssFilter : undefined,
                        }}
                      />

                      {!isSmallSlot && (
                        <div className="slot-overlay-badges">
                          <span className="slot-dim-pill">
                            {(slot.widthMm / 10).toFixed(1).replace('.0', '')} ×{' '}
                            {(slot.heightMm / 10).toFixed(1).replace('.0', '')} cm
                          </span>
                          {dpiStatus && (
                            <span className={`slot-dpi-pill tier-${dpiStatus.tier}`}>
                              {isUpscaled && <Sparkles size={10} />}
                              {Math.round(displayedDpi)} DPI
                              {isUpscaled ? ' ↑' : ''}
                            </span>
                          )}
                        </div>
                      )}

                      {state?.isProcessing && (
                        <div className="slot-processing-pill">
                          <Loader2 size={11} className="spin-icon" />
                          <span>Aprimorando...</span>
                        </div>
                      )}

                      {showOriginalNow && (
                        <div className="slot-original-banner">ORIGINAL</div>
                      )}

                      {liveHud && liveHud.slotId === slot.id ? (
                        <div className="slot-coords-pill">{liveHud.text}</div>
                      ) : (
                        isSelected &&
                        !isSmallSlot &&
                        !state?.isProcessing && (
                          <div className="slot-pan-hint">
                            {dragMode === 'move' ? <Move size={12} /> : <Crop size={12} />}
                            <span>
                              {dragMode === 'move'
                                ? 'Arraste ou puxe os cantos'
                                : canPan
                                  ? 'Arraste para reposicionar corte'
                                  : 'Use zoom para ajustar corte'}
                            </span>
                          </div>
                        )
                      )}
                    </>
                  ) : (
                    <>
                      <div className="slot-empty-content">
                        <ImagePlus size={isSmallSlot ? 16 : 24} strokeWidth={1.6} />
                        <strong>
                          {isSmallSlot ? `${slot.id + 1}` : slot.label}
                        </strong>
                        {!isSmallSlot && <span>Clique ou solte a foto aqui</span>}
                      </div>
                      {liveHud && liveHud.slotId === slot.id && (
                        <div className="slot-coords-pill">{liveHud.text}</div>
                      )}
                    </>
                  )}
                </div>

                {renderCardTextLayer()}

                {isSelected && dragMode === 'move' && (
                  <>
                    {(['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        aria-label={`Redimensionar canto ${handle}`}
                        className={`resize-handle handle-${handle}`}
                        onPointerDown={(e) => handleResizePointerDown(e, slot, handle)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ))}
                  </>
                )}
              </div>
            );
          })}

          {activeGuides.length > 0 && (
            <svg
              className="snap-guides-svg"
              viewBox={`0 0 ${sheetW} ${sheetH}`}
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
                    y2={sheetH}
                    stroke="#1a73e8"
                    strokeWidth={0.45}
                    strokeDasharray="2.2 1.8"
                  />
                ) : (
                  <line
                    key={`y-${idx}`}
                    x1={0}
                    y1={g.posMm}
                    x2={sheetW}
                    y2={g.posMm}
                    stroke="#1a73e8"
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
              viewBox={`0 0 ${sheetW} ${sheetH}`}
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
                  stroke="#5f6368"
                  strokeWidth={0.3}
                  strokeDasharray={seg.dashed ? '2 2' : undefined}
                />
              ))}
            </svg>
          )}
        </div>
      </div>
    </div>
  );
};
