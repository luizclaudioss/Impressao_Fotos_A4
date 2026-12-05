import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Camera, Loader2, X } from 'lucide-react';
import { A4Preview } from './components/A4Preview';
import { ControlPanel } from './components/ControlPanel';
import { PrintSheet } from './components/PrintSheet';
import type {
  DragMode,
  FitMode,
  LoadedPhoto,
  RotationDeg,
  SheetOptions,
  SlotOverride,
  SlotPhotoState,
  SlotRect,
} from './types';
import { readJpegExifOrientation } from './utils/exif';
import { convertHeicToLosslessPng, isHeicFile } from './utils/heic';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  applySlotOverrides,
  computePlacement,
  computeSheetSlots,
  shouldAutoRotate,
} from './utils/layoutMath';
import { downloadPdf, generateA4Pdf } from './utils/pdfGenerator';

function createEmptySlotState(): SlotPhotoState {
  return {
    photo: null,
    fitMode: 'cover',
    zoom: 1,
    panXMm: 0,
    panYMm: 0,
    rotation: 0,
    autoRotated: false,
  };
}

function isSupportedImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|avif|bmp|gif|heic|heif)$/i.test(file.name);
}

async function loadPhotoFromFile(
  file: File,
  onStatus?: (message: string) => void,
): Promise<LoadedPhoto> {
  if (!isSupportedImageFile(file)) {
    throw new Error(`O arquivo "${file.name}" não é uma imagem válida.`);
  }

  const buffer = await file.arrayBuffer();
  const heicDetected = isHeicFile(file, buffer);

  let workingFile = file;
  let exifOrientation = 1;
  let effectiveMimeType = file.type || 'image/jpeg';

  if (heicDetected) {
    onStatus?.('Convertendo foto HEIC do iPhone em resolução original...');
    workingFile = await convertHeicToLosslessPng(file);
    effectiveMimeType = 'image/png';
  } else {
    const isJpeg =
      file.type === 'image/jpeg' ||
      file.type === 'image/jpg' ||
      /\.(jpe?g)$/i.test(file.name);
    exifOrientation = isJpeg ? readJpegExifOrientation(buffer) : 1;
  }

  const objectUrl = URL.createObjectURL(workingFile);
  try {
    const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () =>
        reject(new Error(`Não foi possível abrir a imagem "${file.name}".`));
      img.src = objectUrl;
    });

    return {
      file: workingFile,
      name: file.name,
      mimeType: effectiveMimeType,
      sizeBytes: file.size,
      objectUrl,
      naturalWidth: dims.w,
      naturalHeight: dims.h,
      exifOrientation,
      convertedFromHeic: heicDetected,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export function App() {
  const [options, setOptions] = useState<SheetOptions>({
    preset: '2x-10x15',
    showCropMarks: true,
    gapMm: 12,
    safeMarginFor2x15x21: true,
    single10x15Orientation: 'landscape',
  });

  const [slotStates, setSlotStates] = useState<[SlotPhotoState, SlotPhotoState]>([
    createEmptySlotState(),
    createEmptySlotState(),
  ]);
  const [slotOverrides, setSlotOverrides] = useState<[SlotOverride | null, SlotOverride | null]>([
    null,
    null,
  ]);
  const [dragMode, setDragMode] = useState<DragMode>('move');
  const [selectedSlot, setSelectedSlot] = useState<0 | 1>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingPickSlotRef = useRef<0 | 1>(0);
  const slotStatesRef = useRef(slotStates);
  slotStatesRef.current = slotStates;

  const baseSlots: SlotRect[] = useMemo(() => computeSheetSlots(options), [options]);
  const slots: SlotRect[] = useMemo(
    () => applySlotOverrides(baseSlots, slotOverrides),
    [baseSlots, slotOverrides],
  );
  const hasCustomPositions = slotOverrides.some((ov, idx) => ov !== null && idx < slots.length);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const state of slotStatesRef.current) {
        if (state.photo) {
          URL.revokeObjectURL(state.photo.objectUrl);
        }
      }
    };
  }, []);

  const handleOptionsChange = useCallback(
    (patch: Partial<SheetOptions>) => {
      const geometryChanged =
        patch.preset !== undefined ||
        patch.gapMm !== undefined ||
        patch.safeMarginFor2x15x21 !== undefined ||
        patch.single10x15Orientation !== undefined;

      if (geometryChanged) {
        setSlotOverrides([null, null]);
      }

      setOptions((prev) => {
        const next = { ...prev, ...patch };
        const nextSlots = computeSheetSlots(next);
        if (nextSlots.length === 1 && selectedSlot !== 0) {
          setSelectedSlot(0);
        }
        return next;
      });
    },
    [selectedSlot],
  );

  const handleMoveSlot = useCallback(
    (slotId: 0 | 1, xMm: number, yMm: number) => {
      setSlotOverrides((prev) => {
        const next: [SlotOverride | null, SlotOverride | null] = [prev[0], prev[1]];
        next[slotId] = {
          xMm,
          yMm,
          rotatedFrame: prev[slotId]?.rotatedFrame,
        };
        return next;
      });
    },
    [],
  );

  const handleCenterSlot = useCallback(
    (slotId: 0 | 1, axis: 'h' | 'v' | 'both') => {
      const slot = slots[slotId] ?? slots[0];
      const nextX =
        axis === 'h' || axis === 'both' ? (A4_WIDTH_MM - slot.widthMm) / 2 : slot.xMm;
      const nextY =
        axis === 'v' || axis === 'both' ? (A4_HEIGHT_MM - slot.heightMm) / 2 : slot.yMm;
      handleMoveSlot(slotId, nextX, nextY);
    },
    [slots, handleMoveSlot],
  );

  const handleToggleSlotFrameOrientation = useCallback(
    (slotId: 0 | 1) => {
      const currentSlot = slots[slotId] ?? slots[0];
      const swappedW = currentSlot.heightMm;
      const swappedH = currentSlot.widthMm;
      if (swappedW > A4_WIDTH_MM + 1e-6 || swappedH > A4_HEIGHT_MM + 1e-6) {
        return;
      }

      const cx = currentSlot.xMm + currentSlot.widthMm / 2;
      const cy = currentSlot.yMm + currentSlot.heightMm / 2;
      const nextX = Math.min(Math.max(0, cx - swappedW / 2), A4_WIDTH_MM - swappedW);
      const nextY = Math.min(Math.max(0, cy - swappedH / 2), A4_HEIGHT_MM - swappedH);

      setSlotOverrides((prev) => {
        const next: [SlotOverride | null, SlotOverride | null] = [prev[0], prev[1]];
        next[slotId] = {
          xMm: nextX,
          yMm: nextY,
          rotatedFrame: !(prev[slotId]?.rotatedFrame ?? false),
        };
        return next;
      });

      setSlotStates((prev) => {
        const cur = prev[slotId];
        if (!cur.photo) return prev;
        const placement = computePlacement(
          swappedW,
          swappedH,
          cur.photo.naturalWidth,
          cur.photo.naturalHeight,
          cur.fitMode,
          cur.zoom,
          cur.panXMm,
          cur.panYMm,
          cur.rotation,
        );
        const next: [SlotPhotoState, SlotPhotoState] = [prev[0], prev[1]];
        next[slotId] = {
          ...cur,
          panXMm: placement.clampedPanX,
          panYMm: placement.clampedPanY,
        };
        return next;
      });
    },
    [slots],
  );

  const handleResetSlotPosition = useCallback((slotId: 0 | 1) => {
    setSlotOverrides((prev) => {
      const next: [SlotOverride | null, SlotOverride | null] = [prev[0], prev[1]];
      next[slotId] = null;
      return next;
    });
  }, []);

  const handleResetAllPositions = useCallback(() => {
    setSlotOverrides([null, null]);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (dragMode !== 'move') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const step = e.shiftKey ? 5 : 1;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;

      const active = slots[selectedSlot] ?? slots[0];
      if (!active) return;
      e.preventDefault();
      handleMoveSlot(active.id, active.xMm + dx, active.yMm + dy);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dragMode, slots, selectedSlot, handleMoveSlot]);

  const assignFilesToSlots = useCallback(
    async (fileList: FileList | File[], targetSlot: 0 | 1) => {
      setErrorMsg(null);
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const targets: Array<{ slotId: 0 | 1; file: File }> = [];
      if (files.length >= 2 && slots.length === 2) {
        targets.push({ slotId: 0, file: files[0] });
        targets.push({ slotId: 1, file: files[1] });
      } else {
        targets.push({ slotId: targetSlot, file: files[0] });
      }

      try {
        const loadedPairs = await Promise.all(
          targets.map(async ({ slotId, file }) => ({
            slotId,
            photo: await loadPhotoFromFile(file, setLoadingMessage),
          })),
        );

        setSlotStates((prev) => {
          const next: [SlotPhotoState, SlotPhotoState] = [prev[0], prev[1]];
          for (const { slotId, photo } of loadedPairs) {
            const oldPhoto = next[slotId].photo;
            if (oldPhoto) {
              URL.revokeObjectURL(oldPhoto.objectUrl);
            }
            const slotRect = slots[slotId] ?? slots[0];
            const autoRot = shouldAutoRotate(
              photo.naturalWidth,
              photo.naturalHeight,
              slotRect.widthMm,
              slotRect.heightMm,
            );
            next[slotId] = {
              photo,
              fitMode: 'cover',
              zoom: 1,
              panXMm: 0,
              panYMm: 0,
              rotation: autoRot ? 90 : 0,
              autoRotated: autoRot,
            };
          }
          return next;
        });
        setSelectedSlot(targets[0].slotId);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Erro inesperado ao carregar a imagem selecionada.',
        );
      } finally {
        setLoadingMessage(null);
      }
    },
    [slots],
  );

  const handlePickFile = useCallback((slotId: 0 | 1) => {
    pendingPickSlotRef.current = slotId;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleDuplicateToOther = useCallback(
    (fromSlot: 0 | 1) => {
      if (slots.length < 2) return;
      const toSlot: 0 | 1 = fromSlot === 0 ? 1 : 0;
      const sourceState = slotStates[fromSlot];
      if (!sourceState.photo) return;

      const duplicatedUrl = URL.createObjectURL(sourceState.photo.file);
      const targetRect = slots[toSlot];
      const autoRot = shouldAutoRotate(
        sourceState.photo.naturalWidth,
        sourceState.photo.naturalHeight,
        targetRect.widthMm,
        targetRect.heightMm,
      );

      setSlotStates((prev) => {
        const next: [SlotPhotoState, SlotPhotoState] = [prev[0], prev[1]];
        if (next[toSlot].photo) {
          URL.revokeObjectURL(next[toSlot].photo.objectUrl);
        }
        next[toSlot] = {
          ...sourceState,
          photo: {
            ...sourceState.photo!,
            objectUrl: duplicatedUrl,
          },
          rotation:
            slots[fromSlot].widthMm === targetRect.widthMm &&
            slots[fromSlot].heightMm === targetRect.heightMm
              ? sourceState.rotation
              : autoRot
                ? 90
                : 0,
          autoRotated:
            slots[fromSlot].widthMm === targetRect.widthMm &&
            slots[fromSlot].heightMm === targetRect.heightMm
              ? sourceState.autoRotated
              : autoRot,
          panXMm: 0,
          panYMm: 0,
        };
        return next;
      });
      setSelectedSlot(toSlot);
    },
    [slotStates, slots],
  );

  const handleRemovePhoto = useCallback((slotId: 0 | 1) => {
    setSlotStates((prev) => {
      const next: [SlotPhotoState, SlotPhotoState] = [prev[0], prev[1]];
      if (next[slotId].photo) {
        URL.revokeObjectURL(next[slotId].photo.objectUrl);
      }
      next[slotId] = createEmptySlotState();
      return next;
    });
  }, []);

  const updateSlotState = useCallback(
    (slotId: 0 | 1, updater: (cur: SlotPhotoState, rect: SlotRect) => SlotPhotoState) => {
      const rect = slots[slotId] ?? slots[0];
      setSlotStates((prev) => {
        const next: [SlotPhotoState, SlotPhotoState] = [prev[0], prev[1]];
        next[slotId] = updater(prev[slotId], rect);
        return next;
      });
    },
    [slots],
  );

  const handleFitModeChange = useCallback(
    (slotId: 0 | 1, fitMode: FitMode) => {
      updateSlotState(slotId, (cur) => ({
        ...cur,
        fitMode,
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
      }));
    },
    [updateSlotState],
  );

  const handleRotate = useCallback(
    (slotId: 0 | 1, deltaDeg: -90 | 90) => {
      updateSlotState(slotId, (cur) => {
        const nextRot = (((cur.rotation + deltaDeg) % 360 + 360) % 360) as RotationDeg;
        return {
          ...cur,
          rotation: nextRot,
          autoRotated: false,
          panXMm: 0,
          panYMm: 0,
        };
      });
    },
    [updateSlotState],
  );

  const handlePanChange = useCallback(
    (slotId: 0 | 1, panXMm: number, panYMm: number) => {
      updateSlotState(slotId, (cur, rect) => {
        if (!cur.photo) return cur;
        const placement = computePlacement(
          rect.widthMm,
          rect.heightMm,
          cur.photo.naturalWidth,
          cur.photo.naturalHeight,
          cur.fitMode,
          cur.zoom,
          panXMm,
          panYMm,
          cur.rotation,
        );
        return {
          ...cur,
          panXMm: placement.clampedPanX,
          panYMm: placement.clampedPanY,
        };
      });
    },
    [updateSlotState],
  );

  const handleZoomChange = useCallback(
    (slotId: 0 | 1, zoom: number) => {
      updateSlotState(slotId, (cur, rect) => {
        if (!cur.photo) return cur;
        const placement = computePlacement(
          rect.widthMm,
          rect.heightMm,
          cur.photo.naturalWidth,
          cur.photo.naturalHeight,
          cur.fitMode,
          zoom,
          cur.panXMm,
          cur.panYMm,
          cur.rotation,
        );
        return {
          ...cur,
          zoom,
          panXMm: placement.clampedPanX,
          panYMm: placement.clampedPanY,
        };
      });
    },
    [updateSlotState],
  );

  const handleResetTransform = useCallback(
    (slotId: 0 | 1) => {
      updateSlotState(slotId, (cur) => ({
        ...cur,
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
      }));
    },
    [updateSlotState],
  );

  const handleDownloadPdf = useCallback(async () => {
    setErrorMsg(null);
    setIsExporting(true);
    try {
      const pdfBytes = await generateA4Pdf(slots, slotStates, options);
      const filename = `fotos-a4-${options.preset}.pdf`;
      downloadPdf(pdfBytes, filename);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o PDF. Tente novamente.',
      );
    } finally {
      setIsExporting(false);
    }
  }, [slots, slotStates, options]);

  const handlePrintDirect = useCallback(() => {
    window.print();
  }, []);

  return (
    <>
      <div className="app-shell">
        <header className="topbar">
          <div className="brand">
            <div className="brand-icon">
              <Camera size={20} />
            </div>
            <div>
              <h1>FotoPrint A4</h1>
              <p>Impressão em 10×15 cm ou 15×21 cm na folha A4 sem perda de qualidade</p>
            </div>
          </div>
          <div className="topbar-badge">
            <span>Resolução Original · Sem Recompressão</span>
          </div>
        </header>

        {loadingMessage && (
          <div className="loading-toast" role="status">
            <Loader2 size={18} className="spin-icon" />
            <span>{loadingMessage}</span>
          </div>
        )}

        {errorMsg && (
          <div className="error-toast" role="alert">
            <AlertCircle size={18} />
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="Fechar aviso">
              <X size={16} />
            </button>
          </div>
        )}

        <main className="workspace">
          <A4Preview
            slots={slots}
            slotStates={slotStates}
            selectedSlot={selectedSlot}
            dragMode={dragMode}
            hasCustomPositions={hasCustomPositions}
            showCropMarks={options.showCropMarks}
            onSelectSlot={setSelectedSlot}
            onDragModeChange={setDragMode}
            onMoveSlot={handleMoveSlot}
            onResetPositions={handleResetAllPositions}
            onDropFiles={assignFilesToSlots}
            onPickFile={handlePickFile}
            onPanChange={handlePanChange}
            onZoomChange={handleZoomChange}
          />

          <ControlPanel
            options={options}
            slots={slots}
            slotStates={slotStates}
            selectedSlot={selectedSlot}
            slotOverrides={slotOverrides}
            isExporting={isExporting}
            onOptionsChange={handleOptionsChange}
            onSelectSlot={setSelectedSlot}
            onMoveSlot={handleMoveSlot}
            onCenterSlot={handleCenterSlot}
            onToggleSlotFrameOrientation={handleToggleSlotFrameOrientation}
            onResetSlotPosition={handleResetSlotPosition}
            onPickFile={handlePickFile}
            onDuplicateToOther={handleDuplicateToOther}
            onRemovePhoto={handleRemovePhoto}
            onFitModeChange={handleFitModeChange}
            onRotate={handleRotate}
            onZoomChange={handleZoomChange}
            onResetTransform={handleResetTransform}
            onDownloadPdf={handleDownloadPdf}
            onPrintDirect={handlePrintDirect}
          />
        </main>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void assignFilesToSlots(e.target.files, pendingPickSlotRef.current);
            }
          }}
        />
      </div>

      <PrintSheet
        slots={slots}
        slotStates={slotStates}
        showCropMarks={options.showCropMarks}
      />
    </>
  );
}

export default App;
