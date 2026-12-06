import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Camera, Loader2, Sparkles, X } from 'lucide-react';
import { A4Preview } from './components/A4Preview';
import { ControlPanel } from './components/ControlPanel';
import { PrintSheet } from './components/PrintSheet';
import type {
  DragMode,
  EnhancePresetId,
  FitMode,
  LoadedPhoto,
  PhotoEnhancement,
  RotationDeg,
  SheetOptions,
  SlotOverride,
  SlotPhotoState,
  SlotRect,
} from './types';
import { readJpegExifOrientation } from './utils/exif';
import { convertHeicToLosslessPng, isHeicFile } from './utils/heic';
import {
  ENHANCE_PRESETS,
  computeUpscalePlan,
  getEffectiveEnhancement,
  getEnhancementSignature,
  needsPixelProcessing,
} from './utils/imageProcessor';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_ENHANCEMENT,
  MAX_CUSTOM_SLOTS,
  applySlotOverrides,
  autoPackSlots,
  computePlacement,
  computeSheetSlots,
  shouldAutoRotate,
} from './utils/layoutMath';
import { downloadPdf, generateA4Pdf } from './utils/pdfGenerator';
import {
  analyzePhotoForAutoEnhance,
  downloadBlobFile,
  processPhotoToLosslessPng,
} from './utils/photoPipeline';

function createEmptySlotState(): SlotPhotoState {
  return {
    photo: null,
    processedPhoto: null,
    isProcessing: false,
    fitMode: 'cover',
    zoom: 1,
    panXMm: 0,
    panYMm: 0,
    rotation: 0,
    autoRotated: false,
    enhancement: { ...DEFAULT_ENHANCEMENT },
  };
}

function createSlotArray(count: number): SlotPhotoState[] {
  return Array.from({ length: count }, () => createEmptySlotState());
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
    showRulers: true,
    gapMm: 10,
    safeMarginFor2x15x21: true,
    single10x15Orientation: 'landscape',
    customSlotCount: 2,
  });

  const [slotStates, setSlotStates] = useState<SlotPhotoState[]>(() =>
    createSlotArray(MAX_CUSTOM_SLOTS),
  );
  const [slotOverrides, setSlotOverrides] = useState<Array<SlotOverride | null>>(() =>
    Array.from({ length: MAX_CUSTOM_SLOTS }, () => null),
  );
  const [dragMode, setDragMode] = useState<DragMode>('move');
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isAnalyzingAuto, setIsAnalyzingAuto] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingPickSlotRef = useRef<number>(0);
  const slotStatesRef = useRef(slotStates);
  slotStatesRef.current = slotStates;
  const processTimersRef = useRef<Map<number, number>>(new Map());
  const processTokenRef = useRef<Map<number, number>>(new Map());
  const inFlightSigRef = useRef<Map<number, string>>(new Map());

  const baseSlots: SlotRect[] = useMemo(() => computeSheetSlots(options), [options]);
  const slots: SlotRect[] = useMemo(
    () => applySlotOverrides(baseSlots, slotOverrides),
    [baseSlots, slotOverrides],
  );
  const hasCustomPositions = slotOverrides.some((ov, idx) => ov !== null && idx < slots.length);

  // Revoke all object URLs on unmount
  useEffect(() => {
    return () => {
      for (const timer of processTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      for (const state of slotStatesRef.current) {
        if (state.photo) {
          URL.revokeObjectURL(state.photo.objectUrl);
        }
        if (state.processedPhoto) {
          URL.revokeObjectURL(state.processedPhoto.objectUrl);
        }
      }
    };
  }, []);

  // Automatically trigger debounced Web Worker processing whenever any slot's
  // enhancement, target DPI, or physical size requires pixel processing.
  useEffect(() => {
    for (const slot of slots) {
      const state = slotStates[slot.id];
      if (!state || !state.photo) continue;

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

      const required = needsPixelProcessing(
        enh,
        photo.naturalWidth,
        photo.naturalHeight,
        nativePlacement.effectiveDpi,
      );

      if (!required) {
        const pendingTimer = processTimersRef.current.get(slot.id);
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer);
          processTimersRef.current.delete(slot.id);
        }
        inFlightSigRef.current.delete(slot.id);
        if (state.processedPhoto || state.isProcessing) {
          setSlotStates((prev) => {
            const cur = prev[slot.id];
            if (!cur || (!cur.processedPhoto && !cur.isProcessing)) return prev;
            if (cur.processedPhoto) {
              URL.revokeObjectURL(cur.processedPhoto.objectUrl);
            }
            const next = [...prev];
            next[slot.id] = { ...cur, processedPhoto: null, isProcessing: false };
            return next;
          });
        }
        continue;
      }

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

      if (state.processedPhoto && state.processedPhoto.signature === expectedSig) {
        inFlightSigRef.current.delete(slot.id);
        continue;
      }

      // Skip rescheduling if a timer or worker job for this exact signature is already in flight
      if (inFlightSigRef.current.get(slot.id) === expectedSig) {
        continue;
      }

      const existingTimer = processTimersRef.current.get(slot.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      inFlightSigRef.current.set(slot.id, expectedSig);
      const token = (processTokenRef.current.get(slot.id) ?? 0) + 1;
      processTokenRef.current.set(slot.id, token);

      const timerId = window.setTimeout(() => {
        processTimersRef.current.delete(slot.id);
        setSlotStates((prev) => {
          const cur = prev[slot.id];
          if (!cur || cur.photo?.objectUrl !== photo.objectUrl) return prev;
          const next = [...prev];
          next[slot.id] = { ...cur, isProcessing: true };
          return next;
        });

        void processPhotoToLosslessPng(photo, enh, nativePlacement.effectiveDpi)
          .then((processed) => {
            if (processTokenRef.current.get(slot.id) !== token) {
              URL.revokeObjectURL(processed.objectUrl);
              return;
            }
            inFlightSigRef.current.delete(slot.id);
            setSlotStates((prev) => {
              const cur = prev[slot.id];
              if (!cur || cur.photo?.objectUrl !== photo.objectUrl) {
                URL.revokeObjectURL(processed.objectUrl);
                return prev;
              }
              if (cur.processedPhoto) {
                URL.revokeObjectURL(cur.processedPhoto.objectUrl);
              }
              const next = [...prev];
              next[slot.id] = {
                ...cur,
                processedPhoto: processed,
                isProcessing: false,
              };
              return next;
            });
          })
          .catch((err) => {
            if (processTokenRef.current.get(slot.id) !== token) return;
            inFlightSigRef.current.delete(slot.id);
            setSlotStates((prev) => {
              const cur = prev[slot.id];
              if (!cur) return prev;
              const next = [...prev];
              next[slot.id] = { ...cur, isProcessing: false };
              return next;
            });
            setErrorMsg(
              err instanceof Error
                ? err.message
                : 'Erro ao processar melhoria da imagem.',
            );
          });
      }, 220);

      processTimersRef.current.set(slot.id, timerId);
    }
  }, [slots, slotStates]);

  const handleOptionsChange = useCallback(
    (patch: Partial<SheetOptions>) => {
      const geometryChanged =
        patch.preset !== undefined ||
        patch.gapMm !== undefined ||
        patch.safeMarginFor2x15x21 !== undefined ||
        patch.single10x15Orientation !== undefined;

      if (geometryChanged) {
        setSlotOverrides(Array.from({ length: MAX_CUSTOM_SLOTS }, () => null));
      }

      setOptions((prev) => {
        const next = { ...prev, ...patch };
        const nextSlots = computeSheetSlots(next);
        if (selectedSlot >= nextSlots.length) {
          setSelectedSlot(0);
        }
        return next;
      });
    },
    [selectedSlot],
  );

  const handleAddCustomSlot = useCallback(() => {
    setOptions((prev) => {
      const nextCount = Math.min(MAX_CUSTOM_SLOTS, (prev.customSlotCount ?? 2) + 1);
      return { ...prev, preset: 'custom-free', customSlotCount: nextCount };
    });
  }, []);

  const handleRemoveCustomSlot = useCallback(() => {
    setOptions((prev) => {
      const curCount = prev.customSlotCount ?? 2;
      if (curCount <= 1) return prev;
      const nextCount = curCount - 1;
      if (selectedSlot >= nextCount) {
        setSelectedSlot(nextCount - 1);
      }
      return { ...prev, customSlotCount: nextCount };
    });
  }, [selectedSlot]);

  const handleMoveSlot = useCallback((slotId: number, xMm: number, yMm: number) => {
    setSlotOverrides((prev) => {
      const next = [...prev];
      const existing = prev[slotId];
      next[slotId] = {
        xMm,
        yMm,
        widthMm: existing?.widthMm,
        heightMm: existing?.heightMm,
        rotatedFrame: existing?.rotatedFrame,
      };
      return next;
    });
  }, []);

  const handleResizeSlot = useCallback(
    (slotId: number, xMm: number, yMm: number, widthMm: number, heightMm: number) => {
      setSlotOverrides((prev) => {
        const next = [...prev];
        next[slotId] = {
          xMm,
          yMm,
          widthMm,
          heightMm,
          rotatedFrame: false,
        };
        return next;
      });

      setSlotStates((prev) => {
        const cur = prev[slotId];
        if (!cur?.photo) return prev;
        const placement = computePlacement(
          widthMm,
          heightMm,
          cur.photo.naturalWidth,
          cur.photo.naturalHeight,
          cur.fitMode,
          cur.zoom,
          cur.panXMm,
          cur.panYMm,
          cur.rotation,
        );
        const next = [...prev];
        next[slotId] = {
          ...cur,
          panXMm: placement.clampedPanX,
          panYMm: placement.clampedPanY,
        };
        return next;
      });
    },
    [],
  );

  const handleApplyStandardSize = useCallback(
    (slotId: number, targetW: number, targetH: number) => {
      const currentSlot = slots[slotId] ?? slots[0];
      const cx = currentSlot.xMm + currentSlot.widthMm / 2;
      const cy = currentSlot.yMm + currentSlot.heightMm / 2;
      const nextX = Math.min(Math.max(0, cx - targetW / 2), A4_WIDTH_MM - targetW);
      const nextY = Math.min(Math.max(0, cy - targetH / 2), A4_HEIGHT_MM - targetH);
      handleResizeSlot(slotId, nextX, nextY, targetW, targetH);
    },
    [slots, handleResizeSlot],
  );

  const handleAutoPackSlots = useCallback(() => {
    const packed = autoPackSlots(slots, Math.min(10, Math.max(4, options.gapMm)), 5);
    setSlotOverrides((prev) => {
      const next = [...prev];
      for (let i = 0; i < packed.length; i++) {
        next[i] = packed[i];
      }
      return next;
    });
  }, [slots, options.gapMm]);

  const handleCenterSlot = useCallback(
    (slotId: number, axis: 'h' | 'v' | 'both') => {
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
    (slotId: number) => {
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
        const next = [...prev];
        const existing = prev[slotId];
        if (existing?.widthMm !== undefined && existing?.heightMm !== undefined) {
          next[slotId] = {
            xMm: nextX,
            yMm: nextY,
            widthMm: swappedW,
            heightMm: swappedH,
            rotatedFrame: false,
          };
        } else {
          next[slotId] = {
            xMm: nextX,
            yMm: nextY,
            rotatedFrame: !(existing?.rotatedFrame ?? false),
          };
        }
        return next;
      });

      setSlotStates((prev) => {
        const cur = prev[slotId];
        if (!cur?.photo) return prev;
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
        const next = [...prev];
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

  const handleResetSlotPosition = useCallback((slotId: number) => {
    setSlotOverrides((prev) => {
      const next = [...prev];
      next[slotId] = null;
      return next;
    });
  }, []);

  const handleResetAllPositions = useCallback(() => {
    setSlotOverrides(Array.from({ length: MAX_CUSTOM_SLOTS }, () => null));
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
    async (fileList: FileList | File[], targetSlot: number) => {
      setErrorMsg(null);
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const targets: Array<{ slotId: number; file: File }> = [];
      if (files.length >= 2 && slots.length >= 2) {
        const count = Math.min(files.length, slots.length);
        for (let i = 0; i < count; i++) {
          targets.push({ slotId: (targetSlot + i) % slots.length, file: files[i] });
        }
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
          const next = [...prev];
          for (const { slotId, photo } of loadedPairs) {
            const oldState = next[slotId];
            if (oldState?.photo) {
              URL.revokeObjectURL(oldState.photo.objectUrl);
            }
            if (oldState?.processedPhoto) {
              URL.revokeObjectURL(oldState.processedPhoto.objectUrl);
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
              processedPhoto: null,
              isProcessing: false,
              fitMode: 'cover',
              zoom: 1,
              panXMm: 0,
              panYMm: 0,
              rotation: autoRot ? 90 : 0,
              autoRotated: autoRot,
              enhancement: { ...DEFAULT_ENHANCEMENT },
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

  const handlePickFile = useCallback((slotId: number) => {
    pendingPickSlotRef.current = slotId;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleDuplicateToAll = useCallback(
    (fromSlot: number) => {
      if (slots.length < 2) return;
      const sourceState = slotStates[fromSlot];
      if (!sourceState?.photo) return;
      const sourcePhoto = sourceState.photo;
      const sourceRect = slots[fromSlot];

      setSlotStates((prev) => {
        const next = [...prev];
        for (const targetRect of slots) {
          if (targetRect.id === fromSlot) continue;
          const old = next[targetRect.id];
          if (old?.photo) URL.revokeObjectURL(old.photo.objectUrl);
          if (old?.processedPhoto) URL.revokeObjectURL(old.processedPhoto.objectUrl);

          const duplicatedUrl = URL.createObjectURL(sourcePhoto.file);
          const sameDims =
            Math.abs(sourceRect.widthMm - targetRect.widthMm) < 0.5 &&
            Math.abs(sourceRect.heightMm - targetRect.heightMm) < 0.5;
          const autoRot = shouldAutoRotate(
            sourcePhoto.naturalWidth,
            sourcePhoto.naturalHeight,
            targetRect.widthMm,
            targetRect.heightMm,
          );

          next[targetRect.id] = {
            ...sourceState,
            photo: {
              ...sourcePhoto,
              objectUrl: duplicatedUrl,
            },
            processedPhoto: null,
            isProcessing: false,
            rotation: sameDims ? sourceState.rotation : autoRot ? 90 : 0,
            autoRotated: sameDims ? sourceState.autoRotated : autoRot,
            panXMm: sameDims ? sourceState.panXMm : 0,
            panYMm: sameDims ? sourceState.panYMm : 0,
            enhancement: { ...getEffectiveEnhancement(sourceState.enhancement) },
          };
        }
        return next;
      });
    },
    [slotStates, slots],
  );

  const handleRemovePhoto = useCallback((slotId: number) => {
    setSlotStates((prev) => {
      const next = [...prev];
      if (next[slotId]?.photo) {
        URL.revokeObjectURL(next[slotId].photo!.objectUrl);
      }
      if (next[slotId]?.processedPhoto) {
        URL.revokeObjectURL(next[slotId].processedPhoto!.objectUrl);
      }
      next[slotId] = createEmptySlotState();
      return next;
    });
  }, []);

  const updateSlotState = useCallback(
    (slotId: number, updater: (cur: SlotPhotoState, rect: SlotRect) => SlotPhotoState) => {
      const rect = slots[slotId] ?? slots[0];
      setSlotStates((prev) => {
        const next = [...prev];
        next[slotId] = updater(prev[slotId], rect);
        return next;
      });
    },
    [slots],
  );

  const handleFitModeChange = useCallback(
    (slotId: number, fitMode: FitMode) => {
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
    (slotId: number, deltaDeg: -90 | 90) => {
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
    (slotId: number, panXMm: number, panYMm: number) => {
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
    (slotId: number, zoom: number) => {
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
    (slotId: number) => {
      updateSlotState(slotId, (cur) => ({
        ...cur,
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
      }));
    },
    [updateSlotState],
  );

  const handleEnhancementChange = useCallback(
    (slotId: number, patch: Partial<PhotoEnhancement>) => {
      updateSlotState(slotId, (cur) => ({
        ...cur,
        enhancement: {
          ...getEffectiveEnhancement(cur.enhancement),
          ...patch,
        },
      }));
    },
    [updateSlotState],
  );

  const handleApplyEnhancePreset = useCallback(
    async (slotId: number, preset: EnhancePresetId) => {
      const state = slotStates[slotId];
      if (!state?.photo) return;
      const curEnh = getEffectiveEnhancement(state.enhancement);

      if (preset === 'auto') {
        setIsAnalyzingAuto(true);
        setErrorMsg(null);
        try {
          const autoValues = await analyzePhotoForAutoEnhance(state.photo);
          const rect = slots[slotId] ?? slots[0];
          const p = computePlacement(
            rect.widthMm,
            rect.heightMm,
            state.photo.naturalWidth,
            state.photo.naturalHeight,
            state.fitMode,
            state.zoom,
            state.panXMm,
            state.panYMm,
            state.rotation,
          );
          // Automatically suggest 300 DPI if current DPI is below 280!
          const nextTargetDpi =
            curEnh.targetDpi === 'native' && p.effectiveDpi < 280 ? 300 : curEnh.targetDpi;

          handleEnhancementChange(slotId, {
            preset: 'auto',
            targetDpi: nextTargetDpi,
            ...autoValues,
          });
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Não foi possível analisar a foto automaticamente.',
          );
        } finally {
          setIsAnalyzingAuto(false);
        }
        return;
      }

      handleEnhancementChange(slotId, {
        preset,
        ...ENHANCE_PRESETS[preset],
      });
    },
    [slotStates, slots, handleEnhancementChange],
  );

  const handleDownloadEnhancedPhoto = useCallback(
    async (slotId: number) => {
      const state = slotStates[slotId];
      const slot = slots[slotId];
      if (!state?.photo || !slot) return;

      setErrorMsg(null);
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

      if (state.processedPhoto && state.processedPhoto.signature === expectedSig) {
        downloadBlobFile(state.processedPhoto.file);
        return;
      }

      setLoadingMessage(
        `Gerando PNG sem perdas (${plan.dstW}×${plan.dstH} px · ${Math.round(plan.achievedDpi)} DPI)...`,
      );
      try {
        const processed = await processPhotoToLosslessPng(
          photo,
          enh,
          nativePlacement.effectiveDpi,
        );
        downloadBlobFile(processed.file);
        URL.revokeObjectURL(processed.objectUrl);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Não foi possível exportar a foto melhorada.',
        );
      } finally {
        setLoadingMessage(null);
      }
    },
    [slotStates, slots],
  );

  const handleDownloadPdf = useCallback(async () => {
    setErrorMsg(null);
    setIsExporting(true);
    try {
      const pdfBytes = await generateA4Pdf(slots, slotStates, options, setLoadingMessage);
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
      setLoadingMessage(null);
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
              <h1>FotoPrint A4 Studio</h1>
              <p>
                Diagramação multi-tamanhos na folha A4 · Melhoria fotográfica · Super-Resolução
                300/600 DPI
              </p>
            </div>
          </div>
          <div className="topbar-badge">
            <Sparkles size={14} />
            <span>Lanczos-3 HD · Sem Perda de Qualidade</span>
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
            showRulers={options.showRulers ?? true}
            onSelectSlot={setSelectedSlot}
            onDragModeChange={setDragMode}
            onMoveSlot={handleMoveSlot}
            onResizeSlot={handleResizeSlot}
            onAutoPackSlots={handleAutoPackSlots}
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
            isAnalyzingAuto={isAnalyzingAuto}
            onOptionsChange={handleOptionsChange}
            onSelectSlot={setSelectedSlot}
            onAddCustomSlot={handleAddCustomSlot}
            onRemoveCustomSlot={handleRemoveCustomSlot}
            onMoveSlot={handleMoveSlot}
            onResizeSlot={handleResizeSlot}
            onApplyStandardSize={handleApplyStandardSize}
            onCenterSlot={handleCenterSlot}
            onToggleSlotFrameOrientation={handleToggleSlotFrameOrientation}
            onResetSlotPosition={handleResetSlotPosition}
            onPickFile={handlePickFile}
            onDuplicateToAll={handleDuplicateToAll}
            onRemovePhoto={handleRemovePhoto}
            onFitModeChange={handleFitModeChange}
            onRotate={handleRotate}
            onZoomChange={handleZoomChange}
            onResetTransform={handleResetTransform}
            onEnhancementChange={handleEnhancementChange}
            onApplyEnhancePreset={handleApplyEnhancePreset}
            onDownloadEnhancedPhoto={handleDownloadEnhancedPhoto}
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
