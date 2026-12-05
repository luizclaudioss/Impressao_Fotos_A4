import React from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Info,
  Maximize2,
  Minimize2,
  Printer,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  FitMode,
  LayoutPresetId,
  SheetOptions,
  SlotOverride,
  SlotPhotoState,
  SlotRect,
} from '../types';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  LAYOUT_PRESETS,
  computePlacement,
  getDpiStatus,
} from '../utils/layoutMath';

interface ControlPanelProps {
  options: SheetOptions;
  slots: SlotRect[];
  slotStates: [SlotPhotoState, SlotPhotoState];
  selectedSlot: 0 | 1;
  slotOverrides: [SlotOverride | null, SlotOverride | null];
  isExporting: boolean;
  onOptionsChange: (patch: Partial<SheetOptions>) => void;
  onSelectSlot: (slotId: 0 | 1) => void;
  onMoveSlot: (slotId: 0 | 1, xMm: number, yMm: number) => void;
  onCenterSlot: (slotId: 0 | 1, axis: 'h' | 'v' | 'both') => void;
  onToggleSlotFrameOrientation: (slotId: 0 | 1) => void;
  onResetSlotPosition: (slotId: 0 | 1) => void;
  onPickFile: (slotId: 0 | 1) => void;
  onDuplicateToOther: (fromSlot: 0 | 1) => void;
  onRemovePhoto: (slotId: 0 | 1) => void;
  onFitModeChange: (slotId: 0 | 1, fitMode: FitMode) => void;
  onRotate: (slotId: 0 | 1, deltaDeg: -90 | 90) => void;
  onZoomChange: (slotId: 0 | 1, zoom: number) => void;
  onResetTransform: (slotId: 0 | 1) => void;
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
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  options,
  slots,
  slotStates,
  selectedSlot,
  slotOverrides,
  isExporting,
  onOptionsChange,
  onSelectSlot,
  onMoveSlot,
  onCenterSlot,
  onToggleSlotFrameOrientation,
  onResetSlotPosition,
  onPickFile,
  onDuplicateToOther,
  onRemovePhoto,
  onFitModeChange,
  onRotate,
  onZoomChange,
  onResetTransform,
  onDownloadPdf,
  onPrintDirect,
}) => {
  const activeMeta = LAYOUT_PRESETS.find((p) => p.id === options.preset)!;
  const activeSlot = slots[selectedSlot] ?? slots[0];
  const activeState = slotStates[activeSlot.id];
  const photo = activeState.photo;

  const hasAnyPhoto = slots.some((s) => slotStates[s.id].photo !== null);

  const placement = photo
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

  const dpiStatus = placement ? getDpiStatus(placement.effectiveDpi) : null;

  const isDirectLossless =
    photo !== null &&
    (photo.mimeType === 'image/jpeg' ||
      photo.mimeType === 'image/jpg' ||
      photo.mimeType === 'image/png' ||
      /\.(jpe?g|png)$/i.test(photo.name));

  return (
    <aside className="control-panel">
      <section className="panel-card">
        <h2 className="panel-heading">1. Formato na folha A4</h2>
        <div className="preset-grid">
          {LAYOUT_PRESETS.map((preset) => (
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

        {activeMeta.note && (
          <div className="info-banner">
            <Info size={16} />
            <span>{activeMeta.note}</span>
          </div>
        )}

        <div className="sheet-toggles">
          {options.preset === '2x-10x15' && (
            <label className="range-field">
              <div className="range-header">
                <span>Espaçamento entre as fotos</span>
                <strong>{options.gapMm} mm</strong>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={2}
                value={options.gapMm}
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

          {(options.preset === '2x-15x21' || options.preset === 'mixed-15x21-10x15') && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={options.safeMarginFor2x15x21}
                onChange={(e) => onOptionsChange({ safeMarginFor2x15x21: e.target.checked })}
              />
              <span>Margem segura de impressora (5 mm nas bordas)</span>
            </label>
          )}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={options.showCropMarks}
              onChange={(e) => onOptionsChange({ showCropMarks: e.target.checked })}
            />
            <Scissors size={14} />
            <span>Mostrar marcas de corte</span>
          </label>
        </div>
      </section>

      <section className="panel-card">
        <div className="panel-heading-row">
          <h2 className="panel-heading">2. Ajuste da foto</h2>
          {slots.length === 2 && (
            <div className="slot-tabs">
              {slots.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`slot-tab ${activeSlot.id === s.id ? 'active' : ''}`}
                  onClick={() => onSelectSlot(s.id)}
                >
                  Foto {s.id + 1}
                  {slotStates[s.id].photo ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}
        </div>

        {photo && placement && dpiStatus ? (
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
                {slots.length === 2 && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={`Duplicar para Foto ${activeSlot.id === 0 ? 2 : 1}`}
                    onClick={() => onDuplicateToOther(activeSlot.id)}
                  >
                    <Copy size={15} />
                  </button>
                )}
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

            <div className="segmented-field">
              <span className="field-label">Enquadramento no papel</span>
              <div className="segmented-group">
                <button
                  type="button"
                  className={activeState.fitMode === 'cover' ? 'active' : ''}
                  onClick={() => onFitModeChange(activeSlot.id, 'cover')}
                >
                  <Maximize2 size={14} />
                  Preencher (sem bordas)
                </button>
                <button
                  type="button"
                  className={activeState.fitMode === 'contain' ? 'active' : ''}
                  onClick={() => onFitModeChange(activeSlot.id, 'contain')}
                >
                  <Minimize2 size={14} />
                  Inteira (sem cortes)
                </button>
              </div>
            </div>

            <div className="rotate-row">
              <span className="field-label">
                Rotação
                {activeState.autoRotated && (
                  <span className="auto-badge" title="Rotacionada automaticamente para aproveitar melhor o papel">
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

            <div className={`quality-card tier-${dpiStatus.tier}`}>
              <div className="quality-top">
                <CheckCircle2 size={16} />
                <strong>{dpiStatus.label}</strong>
              </div>
              <p>{dpiStatus.description}</p>
              <div className="quality-footnote">
                {photo.convertedFromHeic
                  ? 'Foto HEIC do iPhone decodificada em PNG sem perdas (resolução nativa preservada).'
                  : isDirectLossless
                    ? 'Arquivo JPEG/PNG original preservado sem recompressão no PDF.'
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

        <div className="position-controls">
          <div className="position-header">
            <span className="field-label">
              Posição da Foto {activeSlot.id + 1} na folha A4
            </span>
            {slotOverrides[activeSlot.id] !== null && (
              <button
                type="button"
                className="text-link-btn"
                onClick={() => onResetSlotPosition(activeSlot.id)}
              >
                Posição padrão
              </button>
            )}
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
