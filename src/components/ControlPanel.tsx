import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  ImageDown,
  Info,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wand2,
} from 'lucide-react';
import type {
  EnhancePresetId,
  FitMode,
  LayoutPresetCategory,
  LayoutPresetId,
  PhotoEnhancement,
  SheetOptions,
  SlotOverride,
  SlotPhotoState,
  SlotRect,
  TargetDpiMode,
} from '../types';
import {
  computeUpscalePlan,
  getEffectiveEnhancement,
  hasToneOrFilterAdjustments,
  needsPixelProcessing,
} from '../utils/imageProcessor';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  LAYOUT_PRESETS,
  MAX_CUSTOM_SLOTS,
  MIN_SLOT_SIZE_MM,
  STANDARD_PHOTO_SIZES,
  computePlacement,
  getDpiStatus,
} from '../utils/layoutMath';

interface ControlPanelProps {
  options: SheetOptions;
  slots: SlotRect[];
  slotStates: SlotPhotoState[];
  selectedSlot: number;
  slotOverrides: Array<SlotOverride | null>;
  isExporting: boolean;
  isAnalyzingAuto: boolean;
  onOptionsChange: (patch: Partial<SheetOptions>) => void;
  onSelectSlot: (slotId: number) => void;
  onAddCustomSlot: () => void;
  onRemoveCustomSlot: () => void;
  onMoveSlot: (slotId: number, xMm: number, yMm: number) => void;
  onResizeSlot: (
    slotId: number,
    xMm: number,
    yMm: number,
    widthMm: number,
    heightMm: number,
  ) => void;
  onApplyStandardSize: (slotId: number, widthMm: number, heightMm: number) => void;
  onCenterSlot: (slotId: number, axis: 'h' | 'v' | 'both') => void;
  onToggleSlotFrameOrientation: (slotId: number) => void;
  onResetSlotPosition: (slotId: number) => void;
  onPickFile: (slotId: number) => void;
  onDuplicateToAll: (fromSlot: number) => void;
  onRemovePhoto: (slotId: number) => void;
  onFitModeChange: (slotId: number, fitMode: FitMode) => void;
  onRotate: (slotId: number, deltaDeg: -90 | 90) => void;
  onZoomChange: (slotId: number, zoom: number) => void;
  onResetTransform: (slotId: number) => void;
  onEnhancementChange: (slotId: number, patch: Partial<PhotoEnhancement>) => void;
  onApplyEnhancePreset: (slotId: number, preset: EnhancePresetId) => void;
  onDownloadEnhancedPhoto: (slotId: number) => void;
  onDownloadPdf: () => void;
  onPrintDirect: () => void;
}

function PresetDiagram({ id }: { id: LayoutPresetId }) {
  return (
    <svg viewBox="0 0 21 30" className="preset-diagram" aria-hidden="true">
      <rect x="0.5" y="0.5" width="20" height="29" rx="1" fill="#ffffff" stroke="#94a3b8" strokeWidth="0.8" />
      {id === '2x-10x15' && (
        <>
          <rect x="3" y="4" width="15" height="10" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="3" y="16" width="15" height="10" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
        </>
      )}
      {id === '1x-10x15' && (
        <rect x="3" y="10" width="15" height="10" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
      )}
      {id === '1x-15x21' && (
        <rect x="3" y="4.5" width="15" height="21" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
      )}
      {id === '2x-15x21' && (
        <>
          <rect x="1" y="1" width="19" height="13.2" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="1" y="15.8" width="19" height="13.2" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
        </>
      )}
      {id === 'mixed-15x21-10x15' && (
        <>
          <rect x="1" y="2" width="19" height="14" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="3" y="17.5" width="15" height="10" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
        </>
      )}
      {id === '2x-13x18' && (
        <>
          <rect x="1.5" y="1.5" width="18" height="13" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="1.5" y="15.5" width="18" height="13" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
        </>
      )}
      {(id === '4x-9x13' || id === '4x-7x10' || id === '4x-9x9') && (
        <>
          <rect x="2" y="3" width="7.5" height={id === '4x-9x9' ? 8.5 : 11} rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="11.5" y="3" width="7.5" height={id === '4x-9x9' ? 8.5 : 11} rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="2" y={id === '4x-9x9' ? 14 : 16} width="7.5" height={id === '4x-9x9' ? 8.5 : 11} rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="11.5" y={id === '4x-9x9' ? 14 : 16} width="7.5" height={id === '4x-9x9' ? 8.5 : 11} rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
        </>
      )}
      {id === '8x-3x4' && (
        <>
          {[0, 1, 2, 3].map((c) =>
            [0, 1].map((r) => (
              <rect
                key={`${c}-${r}`}
                x={2.5 + c * 4.2}
                y={8 + r * 6.5}
                width="3.2"
                height="4.4"
                rx="0.4"
                fill="#3b82f6"
                fillOpacity="0.28"
                stroke="#3b82f6"
                strokeWidth="0.6"
              />
            )),
          )}
        </>
      )}
      {(id === '1x-18x24' || id === '1x-20x25') && (
        <rect x="1.5" y="2.5" width="18" height="25" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
      )}
      {id === '1x-a4' && (
        <rect x="1" y="1" width="19" height="28" rx="0.4" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
      )}
      {id === 'custom-free' && (
        <>
          <rect x="2" y="2.5" width="11" height="13" rx="0.6" fill="#3b82f6" fillOpacity="0.22" stroke="#3b82f6" strokeWidth="0.8" />
          <rect x="14" y="2.5" width="5" height="7" rx="0.6" fill="#10b981" fillOpacity="0.28" stroke="#10b981" strokeWidth="0.8" />
          <rect x="2" y="17" width="17" height="10" rx="0.6" fill="#8b5cf6" fillOpacity="0.22" stroke="#8b5cf6" strokeWidth="0.8" />
        </>
      )}
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCmVal(mm: number): number {
  return Number((mm / 10).toFixed(1));
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  options,
  slots,
  slotStates,
  selectedSlot,
  slotOverrides,
  isExporting,
  isAnalyzingAuto,
  onOptionsChange,
  onSelectSlot,
  onAddCustomSlot,
  onRemoveCustomSlot,
  onMoveSlot,
  onResizeSlot,
  onApplyStandardSize,
  onCenterSlot,
  onToggleSlotFrameOrientation,
  onResetSlotPosition,
  onPickFile,
  onDuplicateToAll,
  onRemovePhoto,
  onFitModeChange,
  onRotate,
  onZoomChange,
  onResetTransform,
  onEnhancementChange,
  onApplyEnhancePreset,
  onDownloadEnhancedPhoto,
  onDownloadPdf,
  onPrintDirect,
}) => {
  const activeMeta = LAYOUT_PRESETS.find((p) => p.id === options.preset)!;
  const [presetCat, setPresetCat] = useState<LayoutPresetCategory>(activeMeta.category);
  const [editorTab, setEditorTab] = useState<'frame' | 'enhance'>('frame');
  const [lockAspect, setLockAspect] = useState(false);

  useEffect(() => {
    setPresetCat(activeMeta.category);
  }, [activeMeta.category]);

  const activeSlot = slots[selectedSlot] ?? slots[0];
  const activeState = slotStates[activeSlot.id];
  const photo = activeState?.photo ?? null;
  const enh = getEffectiveEnhancement(activeState?.enhancement);

  const hasAnyPhoto = slots.some((s) => slotStates[s.id]?.photo !== null);

  const nativePlacement = photo
    ? computePlacement(
        activeSlot.widthMm,
        activeSlot.heightMm,
        photo.naturalWidth,
        photo.naturalHeight,
        activeState.fitMode,
        activeState.zoom,
        activeState.panXMm,
        activeState.panYMm,
        activeState.rotation,
      )
    : null;

  const upscalePlan =
    photo && nativePlacement
      ? computeUpscalePlan(
          photo.naturalWidth,
          photo.naturalHeight,
          nativePlacement.effectiveDpi,
          enh.targetDpi,
        )
      : null;

  const isEnhancedOrUpscaled =
    photo && nativePlacement
      ? needsPixelProcessing(
          enh,
          photo.naturalWidth,
          photo.naturalHeight,
          nativePlacement.effectiveDpi,
        )
      : false;

  const finalDpi = upscalePlan ? upscalePlan.achievedDpi : (nativePlacement?.effectiveDpi ?? 0);
  const dpiStatus = photo && nativePlacement ? getDpiStatus(finalDpi) : null;

  const isDirectLossless =
    photo !== null &&
    !isEnhancedOrUpscaled &&
    (photo.mimeType === 'image/jpeg' ||
      photo.mimeType === 'image/jpg' ||
      photo.mimeType === 'image/png' ||
      /\.(jpe?g|png)$/i.test(photo.name));

  const visiblePresets = LAYOUT_PRESETS.filter((p) => p.category === presetCat);

  const showGapSlider =
    options.preset === '2x-10x15' ||
    options.preset === '2x-13x18' ||
    options.preset === '4x-9x13' ||
    options.preset === '4x-7x10' ||
    options.preset === '4x-9x9' ||
    options.preset === '8x-3x4';

  const showSafeMargin =
    options.preset === '2x-15x21' ||
    options.preset === 'mixed-15x21-10x15' ||
    options.preset === '1x-a4';

  const handleCustomDimChange = (axis: 'w' | 'h', cmValue: number) => {
    if (Number.isNaN(cmValue) || cmValue <= 0) return;
    const rawMm = Math.round(cmValue * 10);
    const aspect = activeSlot.widthMm / Math.max(1, activeSlot.heightMm);

    let nextW = activeSlot.widthMm;
    let nextH = activeSlot.heightMm;

    if (axis === 'w') {
      nextW = Math.min(A4_WIDTH_MM, Math.max(MIN_SLOT_SIZE_MM, rawMm));
      if (lockAspect) {
        nextH = Math.min(A4_HEIGHT_MM, Math.max(MIN_SLOT_SIZE_MM, Math.round(nextW / aspect)));
      }
    } else {
      nextH = Math.min(A4_HEIGHT_MM, Math.max(MIN_SLOT_SIZE_MM, rawMm));
      if (lockAspect) {
        nextW = Math.min(A4_WIDTH_MM, Math.max(MIN_SLOT_SIZE_MM, Math.round(nextH * aspect)));
      }
    }

    const cx = activeSlot.xMm + activeSlot.widthMm / 2;
    const cy = activeSlot.yMm + activeSlot.heightMm / 2;
    const nextX = Math.min(Math.max(0, cx - nextW / 2), A4_WIDTH_MM - nextW);
    const nextY = Math.min(Math.max(0, cy - nextH / 2), A4_HEIGHT_MM - nextH);
    onResizeSlot(activeSlot.id, nextX, nextY, nextW, nextH);
  };

  return (
    <aside className="control-panel">
      {/* 1. Layout & Sheet */}
      <section className="panel-card">
        <div className="panel-heading-row">
          <h2 className="panel-heading">1. Formato na folha A4</h2>
          <span className="pill-subtle">{slots.length} {slots.length === 1 ? 'foto' : 'fotos'}</span>
        </div>

        <div className="category-tabs" role="tablist" aria-label="Categorias de formatos">
          <button
            type="button"
            role="tab"
            aria-selected={presetCat === 'classics'}
            className={presetCat === 'classics' ? 'active' : ''}
            onClick={() => setPresetCat('classics')}
          >
            Clássicos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={presetCat === 'multi'}
            className={presetCat === 'multi' ? 'active' : ''}
            onClick={() => setPresetCat('multi')}
          >
            Grade & Mini
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={presetCat === 'enlargements'}
            className={presetCat === 'enlargements' ? 'active' : ''}
            onClick={() => setPresetCat('enlargements')}
          >
            Grandes & Livre
          </button>
        </div>

        <div className="preset-grid">
          {visiblePresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${options.preset === preset.id ? 'active' : ''}`}
              onClick={() => onOptionsChange({ preset: preset.id })}
            >
              <PresetDiagram id={preset.id} />
              <div className="preset-text">
                <strong>{preset.title}</strong>
                <span>{preset.subtitle}</span>
              </div>
            </button>
          ))}
        </div>

        {options.preset === 'custom-free' && (
          <div className="custom-slot-bar">
            <button
              type="button"
              className="secondary-btn small"
              disabled={slots.length >= MAX_CUSTOM_SLOTS}
              onClick={onAddCustomSlot}
            >
              <Plus size={14} />
              Adicionar foto ({slots.length}/{MAX_CUSTOM_SLOTS})
            </button>
            <button
              type="button"
              className="secondary-btn small"
              disabled={slots.length <= 1}
              onClick={onRemoveCustomSlot}
            >
              Remover última
            </button>
          </div>
        )}

        {activeMeta.note && (
          <div className="info-banner">
            <Info size={15} />
            <span>{activeMeta.note}</span>
          </div>
        )}

        <div className="sheet-toggles">
          {showGapSlider && (
            <label className="range-field">
              <div className="range-header">
                <span>Espaçamento entre fotos</span>
                <strong>{options.gapMm} mm</strong>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={2}
                value={Math.min(20, options.gapMm)}
                onChange={(e) => onOptionsChange({ gapMm: Number(e.target.value) })}
              />
            </label>
          )}

          {options.preset === '1x-10x15' && (
            <div className="segmented-field">
              <span className="field-label">Orientação do molde 10×15</span>
              <div className="segmented-group">
                <button
                  type="button"
                  className={options.single10x15Orientation === 'landscape' ? 'active' : ''}
                  onClick={() => onOptionsChange({ single10x15Orientation: 'landscape' })}
                >
                  Paisagem (15×10)
                </button>
                <button
                  type="button"
                  className={options.single10x15Orientation === 'portrait' ? 'active' : ''}
                  onClick={() => onOptionsChange({ single10x15Orientation: 'portrait' })}
                >
                  Retrato (10×15)
                </button>
              </div>
            </div>
          )}

          {showSafeMargin && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.safeMarginFor2x15x21}
                onChange={(e) => onOptionsChange({ safeMarginFor2x15x21: e.target.checked })}
              />
              <span>Margem segura de impressora (5 mm nas bordas)</span>
            </label>
          )}

          <div className="toggle-pair">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.showCropMarks}
                onChange={(e) => onOptionsChange({ showCropMarks: e.target.checked })}
              />
              <Scissors size={14} />
              <span>Marcas de corte</span>
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.showRulers ?? true}
                onChange={(e) => onOptionsChange({ showRulers: e.target.checked })}
              />
              <Ruler size={14} />
              <span>Réguas (cm)</span>
            </label>
          </div>
        </div>
      </section>

      {/* 2. Studio Photo Editor */}
      <section className="panel-card">
        <div className="panel-heading-row">
          <h2 className="panel-heading">2. Estúdio da foto</h2>
          <span className="pill-subtle">
            {formatCmVal(activeSlot.widthMm)} × {formatCmVal(activeSlot.heightMm)} cm
          </span>
        </div>

        {slots.length > 1 && (
          <div className="slot-tabs-wrap">
            {slots.map((s) => {
              const hasPh = Boolean(slotStates[s.id]?.photo);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`slot-tab ${activeSlot.id === s.id ? 'active' : ''} ${hasPh ? 'filled' : ''}`}
                  onClick={() => onSelectSlot(s.id)}
                >
                  Foto {s.id + 1}
                  {hasPh ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
        )}

        {photo && nativePlacement && dpiStatus ? (
          <div className="photo-editor">
            <div className="photo-file-bar">
              <div className="photo-file-meta">
                <strong title={photo.name}>{photo.name}</strong>
                <span>
                  {photo.naturalWidth} × {photo.naturalHeight} px · {formatBytes(photo.sizeBytes)}
                </span>
              </div>
              <div className="photo-file-actions">
                <button
                  type="button"
                  className="icon-btn"
                  title="Trocar foto"
                  onClick={() => onPickFile(activeSlot.id)}
                >
                  <Upload size={15} />
                </button>
                {slots.length >= 2 && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={
                      slots.length === 2
                        ? `Duplicar para Foto ${activeSlot.id === 0 ? 2 : 1}`
                        : 'Preencher todos os espaços com esta foto'
                    }
                    onClick={() => onDuplicateToAll(activeSlot.id)}
                  >
                    <Copy size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title="Baixar esta foto melhorada (PNG alta resolução com DPI)"
                  onClick={() => onDownloadEnhancedPhoto(activeSlot.id)}
                >
                  <ImageDown size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  title="Remover foto"
                  onClick={() => onRemovePhoto(activeSlot.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            {/* Editor Sub-Tabs */}
            <div className="editor-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'frame'}
                className={editorTab === 'frame' ? 'active' : ''}
                onClick={() => setEditorTab('frame')}
              >
                <SlidersHorizontal size={14} />
                Tamanho & Corte
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorTab === 'enhance'}
                className={editorTab === 'enhance' ? 'active' : ''}
                onClick={() => setEditorTab('enhance')}
              >
                <Wand2 size={14} />
                Melhoria & DPI
                {isEnhancedOrUpscaled && <span className="active-dot" />}
              </button>
            </div>

            {editorTab === 'enhance' ? (
              <div className="enhance-panel">
                {/* Super-Resolution DPI Booster */}
                <div className="dpi-boost-box">
                  <div className="dpi-boost-header">
                    <span className="field-label">
                      <ArrowUpRight size={14} />
                      Super-Resolução (Aumentar DPI)
                    </span>
                    {activeState.isProcessing && (
                      <span className="processing-tag">
                        <Loader2 size={11} className="spin-icon" />
                        Processando
                      </span>
                    )}
                  </div>

                  <div className="segmented-group triple">
                    {(
                      [
                        { value: 'native', label: 'Original' },
                        { value: 300, label: '300 DPI Pro' },
                        { value: 600, label: '600 DPI HD' },
                      ] as Array<{ value: TargetDpiMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        className={enh.targetDpi === opt.value ? 'active' : ''}
                        onClick={() =>
                          onEnhancementChange(activeSlot.id, { targetDpi: opt.value })
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {upscalePlan && (
                    <div className="dpi-telemetry">
                      <div>
                        <span>Original:</span>{' '}
                        <strong>
                          {photo.naturalWidth}×{photo.naturalHeight} px (
                          {Math.round(nativePlacement.effectiveDpi)} DPI)
                        </strong>
                      </div>
                      {upscalePlan.factor > 1.02 ? (
                        <div className="dpi-telemetry-boost">
                          <span>Saída Lanczos-3:</span>{' '}
                          <strong>
                            {upscalePlan.dstW}×{upscalePlan.dstH} px (
                            {Math.round(upscalePlan.achievedDpi)} DPI ·{' '}
                            {upscalePlan.factor.toFixed(2).replace('.', ',')}×)
                          </strong>
                        </div>
                      ) : enh.targetDpi !== 'native' ? (
                        <div className="dpi-telemetry-ok">
                          Sua foto já supera {enh.targetDpi} DPI neste tamanho — pixels nativos
                          mantidos sem redução!
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* 1-Click Enhancement Presets */}
                <div className="enhance-presets-block">
                  <div className="position-header">
                    <span className="field-label">Melhoria em 1 clique</span>
                    {hasToneOrFilterAdjustments(enh) && (
                      <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => onApplyEnhancePreset(activeSlot.id, 'none')}
                      >
                        Resetar ajustes
                      </button>
                    )}
                  </div>

                  <div className="enhance-preset-grid">
                    {(
                      [
                        { id: 'auto', label: isAnalyzingAuto ? 'Analisando...' : '✨ Auto Estúdio' },
                        { id: 'portrait', label: 'Retrato' },
                        { id: 'vivid', label: 'Cores Vivas' },
                        { id: 'bw', label: 'P&B Fino' },
                      ] as Array<{ id: EnhancePresetId; label: string }>
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isAnalyzingAuto && p.id === 'auto'}
                        className={`chip-btn ${enh.preset === p.id ? 'active' : ''}`}
                        onClick={() => onApplyEnhancePreset(activeSlot.id, p.id)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Fine-tuning Sliders */}
                <div className="sliders-stack">
                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Brilho / Exposição</span>
                      <strong>
                        {enh.brightness > 0 ? `+${enh.brightness}` : enh.brightness}
                      </strong>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={enh.brightness}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          brightness: Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Contraste</span>
                      <strong>
                        {enh.contrast > 0 ? `+${enh.contrast}` : enh.contrast}
                      </strong>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={enh.contrast}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          contrast: Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Vividez / Saturação</span>
                      <strong>
                        {enh.saturation === -100
                          ? 'P&B'
                          : enh.saturation > 0
                            ? `+${enh.saturation}`
                            : enh.saturation}
                      </strong>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={50}
                      step={1}
                      value={enh.saturation}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          saturation: Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Temperatura (Frio ↔ Quente)</span>
                      <strong>{enh.warmth > 0 ? `+${enh.warmth}` : enh.warmth}</strong>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={30}
                      step={1}
                      value={enh.warmth}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          warmth: Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Nitidez de Impressão (Unsharp Mask)</span>
                      <strong>{enh.sharpness}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={enh.sharpness}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          sharpness: Number(e.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="range-field compact">
                    <div className="range-header">
                      <span>Redução de Ruído (Preserva bordas)</span>
                      <strong>{enh.denoise}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={enh.denoise}
                      onChange={(e) =>
                        onEnhancementChange(activeSlot.id, {
                          preset: 'none',
                          denoise: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                </div>

                <button
                  type="button"
                  className="secondary-btn"
                  disabled={activeState.isProcessing}
                  onClick={() => onDownloadEnhancedPhoto(activeSlot.id)}
                >
                  <ImageDown size={15} />
                  Baixar foto melhorada (PNG · {Math.round(finalDpi)} DPI)
                </button>
              </div>
            ) : (
              /* Frame, Size & Crop Tab */
              <div className="frame-panel">
                <div className="segmented-field">
                  <span className="field-label">Enquadramento no molde</span>
                  <div className="segmented-group">
                    <button
                      type="button"
                      className={activeState.fitMode === 'cover' ? 'active' : ''}
                      onClick={() => onFitModeChange(activeSlot.id, 'cover')}
                    >
                      <Maximize2 size={14} />
                      Preencher
                    </button>
                    <button
                      type="button"
                      className={activeState.fitMode === 'contain' ? 'active' : ''}
                      onClick={() => onFitModeChange(activeSlot.id, 'contain')}
                    >
                      <Minimize2 size={14} />
                      Inteira
                    </button>
                  </div>
                </div>

                <div className="rotate-row">
                  <span className="field-label">
                    Rotação da imagem
                    {activeState.autoRotated && (
                      <span
                        className="auto-badge"
                        title="Rotacionada automaticamente para aproveitar melhor o papel"
                      >
                        <Sparkles size={11} /> Auto
                      </span>
                    )}
                  </span>
                  <div className="rotate-buttons">
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => onRotate(activeSlot.id, -90)}
                    >
                      <RotateCcw size={14} /> -90°
                    </button>
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => onRotate(activeSlot.id, 90)}
                    >
                      <RotateCw size={14} /> +90°
                    </button>
                    <button
                      type="button"
                      className="secondary-btn small"
                      onClick={() => onResetTransform(activeSlot.id)}
                    >
                      Centralizar
                    </button>
                  </div>
                </div>

                <label className="range-field">
                  <div className="range-header">
                    <span>Zoom no enquadramento</span>
                    <strong>{Math.round(activeState.zoom * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.02}
                    value={activeState.zoom}
                    onChange={(e) => onZoomChange(activeSlot.id, Number(e.target.value))}
                  />
                </label>
              </div>
            )}

            {/* DPI Quality Summary Card */}
            <div className={`quality-card tier-${dpiStatus.tier}`}>
              <div className="quality-top">
                <CheckCircle2 size={16} />
                <strong>{dpiStatus.label}</strong>
                {upscalePlan && upscalePlan.factor > 1.02 && (
                  <span className="boost-pill">
                    ↑ {upscalePlan.factor.toFixed(1).replace('.', ',')}× HD
                  </span>
                )}
              </div>
              <p>{dpiStatus.description}</p>
              <div className="quality-footnote">
                {isEnhancedOrUpscaled
                  ? 'Saída em PNG sem perdas (Lanczos-3 + pHYs DPI) preservando cada detalhe no PDF.'
                  : photo.convertedFromHeic
                    ? 'Foto HEIC do iPhone decodificada em PNG sem perdas (resolução nativa preservada).'
                    : isDirectLossless
                      ? 'Arquivo JPEG/PNG original incorporado sem recompressão no PDF.'
                      : 'Convertido em PNG sem perdas na resolução nativa para o PDF.'}
              </div>
            </div>
          </div>
        ) : (
          <div className="empty-editor">
            <p>Nenhuma foto selecionada neste espaço.</p>
            <button
              type="button"
              className="primary-btn"
              onClick={() => onPickFile(activeSlot.id)}
            >
              <Upload size={16} />
              Escolher Foto {activeSlot.id + 1}
            </button>
          </div>
        )}

        {/* Per-Slot Resize & Position Controls (always available even before picking photo) */}
        <div className="position-controls">
          <div className="position-header">
            <span className="field-label">
              Redimensionar Foto {activeSlot.id + 1}
            </span>
            {slotOverrides[activeSlot.id] !== null && (
              <button
                type="button"
                className="text-link-btn"
                onClick={() => onResetSlotPosition(activeSlot.id)}
              >
                Medida padrão
              </button>
            )}
          </div>

          <div className="size-chips-grid">
            {STANDARD_PHOTO_SIZES.map((sz) => {
              const isCurrent =
                (Math.abs(activeSlot.widthMm - sz.widthMm) < 0.6 &&
                  Math.abs(activeSlot.heightMm - sz.heightMm) < 0.6) ||
                (Math.abs(activeSlot.widthMm - sz.heightMm) < 0.6 &&
                  Math.abs(activeSlot.heightMm - sz.widthMm) < 0.6);
              return (
                <button
                  key={sz.id}
                  type="button"
                  className={`size-chip ${isCurrent ? 'active' : ''}`}
                  title={`${sz.label} (${sz.tag})`}
                  onClick={() => onApplyStandardSize(activeSlot.id, sz.widthMm, sz.heightMm)}
                >
                  <strong>{sz.label}</strong>
                  <span>{sz.tag}</span>
                </button>
              );
            })}
          </div>

          <div className="dim-inputs-row">
            <label className="coord-field">
              <span>Largura (cm)</span>
              <input
                type="number"
                step={0.5}
                min={MIN_SLOT_SIZE_MM / 10}
                max={A4_WIDTH_MM / 10}
                value={formatCmVal(activeSlot.widthMm)}
                onChange={(e) => handleCustomDimChange('w', Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className={`lock-aspect-btn ${lockAspect ? 'active' : ''}`}
              title={lockAspect ? 'Proporção travada' : 'Travar proporção ao digitar'}
              onClick={() => setLockAspect((v) => !v)}
            >
              {lockAspect ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <label className="coord-field">
              <span>Altura (cm)</span>
              <input
                type="number"
                step={0.5}
                min={MIN_SLOT_SIZE_MM / 10}
                max={A4_HEIGHT_MM / 10}
                value={formatCmVal(activeSlot.heightMm)}
                onChange={(e) => handleCustomDimChange('h', Number(e.target.value))}
              />
            </label>
          </div>

          <div className="coord-inputs">
            <label className="coord-field">
              <span>Esquerda (mm)</span>
              <input
                type="number"
                step={1}
                min={0}
                max={Number((A4_WIDTH_MM - activeSlot.widthMm).toFixed(1))}
                value={Number(activeSlot.xMm.toFixed(1))}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) {
                    onMoveSlot(activeSlot.id, val, activeSlot.yMm);
                  }
                }}
              />
            </label>
            <label className="coord-field">
              <span>Topo (mm)</span>
              <input
                type="number"
                step={1}
                min={0}
                max={Number((A4_HEIGHT_MM - activeSlot.heightMm).toFixed(1))}
                value={Number(activeSlot.yMm.toFixed(1))}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) {
                    onMoveSlot(activeSlot.id, activeSlot.xMm, val);
                  }
                }}
              />
            </label>
          </div>

          <div className="position-actions">
            <button
              type="button"
              className="secondary-btn small"
              onClick={() => onCenterSlot(activeSlot.id, 'h')}
            >
              Centralizar H
            </button>
            <button
              type="button"
              className="secondary-btn small"
              onClick={() => onCenterSlot(activeSlot.id, 'v')}
            >
              Centralizar V
            </button>
            <button
              type="button"
              className="secondary-btn small"
              disabled={
                activeSlot.heightMm > A4_WIDTH_MM + 1e-6 ||
                activeSlot.widthMm > A4_HEIGHT_MM + 1e-6
              }
              title="Alterna o molde entre paisagem e retrato (ex.: 15×10 ↔ 10×15)"
              onClick={() => onToggleSlotFrameOrientation(activeSlot.id)}
            >
              Girar molde
            </button>
          </div>
        </div>
      </section>

      {/* 3. Export & Print */}
      <section className="panel-card export-card">
        <h2 className="panel-heading">3. Gerar e imprimir</h2>
        <div className="export-actions">
          <button
            type="button"
            className="primary-btn large"
            disabled={!hasAnyPhoto || isExporting}
            onClick={onDownloadPdf}
          >
            <Download size={18} />
            {isExporting ? 'Gerando PDF 1:1...' : 'Baixar PDF 1:1 (Sem Perda)'}
          </button>
          <button
            type="button"
            className="secondary-btn large"
            disabled={!hasAnyPhoto || isExporting}
            onClick={onPrintDirect}
          >
            <Printer size={18} />
            Imprimir Direto
          </button>
        </div>

        <div className="print-tip">
          <strong>Dica para medidas exatas:</strong> na janela de impressão (do navegador ou do PDF),
          selecione <strong>Tamanho Real / Escala 100%</strong> e desative{' '}
          <em>"Ajustar à página"</em>.
        </div>
      </section>
    </aside>
  );
};
