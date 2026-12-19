import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Camera, Loader2, Sparkles, X } from 'lucide-react';
import { A4Preview } from './components/A4Preview';
import { ControlPanel } from './components/ControlPanel';
import { PrintSheet } from './components/PrintSheet';
import type {
  CardTextConfig,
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
import { DEFAULT_CARD_TEXT, computeCardRegions } from './utils/cardText';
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
  DEFAULT_ENHANCEMENT,
  MAX_CUSTOM_SLOTS,
  applySlotOverrides,
  autoPackSlots,
  computePlacement,
  computeSheetSlots,
  getSheetDimensions,
  placeExtraSlot,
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
    cardText: { ...DEFAULT_CARD_TEXT },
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
    sheetOrientation: 'portrait',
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

  const sheetOrientation = options.sheetOrientation ?? 'portrait';
  const baseSlots: SlotRect[] = useMemo(() => computeSheetSlots(options), [options]);
  const slots: SlotRect[] = useMemo(
    () => applySlotOverrides(baseSlots, slotOverrides, sheetOrientation),
    [baseSlots, slotOverrides, sheetOrientation],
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
  // enhancement, target DPI, or physical photo region size requires pixel processing.
  useEffect(() => {
    for (const slot of slots) {
      const state = slotStates[slot.id];
      if (!state || !state.photo) continue;

      const photo = state.photo;
      const enh = getEffectiveEnhancement(state.enhancement);
      const regions = computeCardRegions(slot, state.cardText);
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
      const orientationChanged =
        patch.sheetOrientation !== undefined &&
        patch.sheetOrientation !== (options.sheetOrientation ?? 'portrait');

      const geometryChanged =
        patch.preset !== undefined ||
        patch.gapMm !== undefined ||
        patch.safeMarginFor2x15x21 !== undefined ||
        patch.single10x15Orientation !== undefined ||
        orientationChanged;

      const next = { ...options, ...patch };
      if (patch.preset !== undefined) {
        next.extraSlots = undefined;
        next.trimmedBaseSlots = undefined;
      }
      const nextSlots = computeSheetSlots(next);

      if (geometryChanged) {
        setSlotOverrides(Array.from({ length: MAX_CUSTOM_SLOTS }, () => null));
      }

      if (orientationChanged) {
        setSlotStates((prev) =>
          prev.map((cur, idx) => {
            if (!cur.photo) return cur;
            const targetRect = nextSlots[idx] ?? nextSlots[0];
            const regions = computeCardRegions(targetRect, cur.cardText);
            const autoRot = shouldAutoRotate(
              cur.photo.naturalWidth,
              cur.photo.naturalHeight,
              regions.photoRect.widthMm,
              regions.photoRect.heightMm,
            );
            return {
              ...cur,
              rotation: autoRot ? 90 : 0,
              autoRotated: autoRot,
              panXMm: 0,
              panYMm: 0,
            };
          }),
        );
      }

      if (selectedSlot >= nextSlots.length) {
        setSelectedSlot(0);
      }

      setOptions(next);
    },
    [options, selectedSlot],
  );

  const handleAddCustomSlot = useCallback(() => {
    if (slots.length >= MAX_CUSTOM_SLOTS) return;
    const active = slots[selectedSlot] ?? slots[0];
    const desiredW = active?.widthMm ?? 100;
    const desiredH = active?.heightMm ?? 70;
    const newIndex = slots.length;

    if (hasCustomPositions) {
      const placed = placeExtraSlot(
        slots,
        desiredW,
        desiredH,
        options.gapMm,
        sheetOrientation,
      );
      setSlotOverrides((prev) => {
        const next = [...prev];
        next[newIndex] = {
          xMm: placed.xMm,
          yMm: placed.yMm,
          widthMm: placed.widthMm,
          heightMm: placed.heightMm,
        };
        return next;
      });
    }

    setOptions((prev) => {
      if (prev.preset === 'custom-free') {
        const nextCount = Math.min(MAX_CUSTOM_SLOTS, (prev.customSlotCount ?? 2) + 1);
        return { ...prev, customSlotCount: nextCount };
      }
      const trimmed = prev.trimmedBaseSlots ?? 0;
      if (trimmed > 0) {
        return { ...prev, trimmedBaseSlots: trimmed - 1 };
      }
      const nextExtras = [...(prev.extraSlots ?? []), { widthMm: desiredW, heightMm: desiredH }];
      return { ...prev, extraSlots: nextExtras };
    });

    setSelectedSlot(newIndex);
  }, [slots, selectedSlot, hasCustomPositions, options.gapMm, sheetOrientation]);

  const handleRemoveCustomSlot = useCallback(() => {
    if (slots.length <= 1) return;
    const nextCount = slots.length - 1;

    setSlotOverrides((prev) => {
      if (prev[nextCount] === null) return prev;
      const next = [...prev];
      next[nextCount] = null;
      return next;
    });

    setOptions((prev) => {
      if (prev.preset === 'custom-free') {
        const curCount = prev.customSlotCount ?? 2;
        if (curCount <= 1) return prev;
        return { ...prev, customSlotCount: curCount - 1 };
      }
      if (prev.extraSlots && prev.extraSlots.length > 0) {
        const nextExtras = prev.extraSlots.slice(0, -1);
        return { ...prev, extraSlots: nextExtras.length > 0 ? nextExtras : undefined };
      }
      return { ...prev, trimmedBaseSlots: (prev.trimmedBaseSlots ?? 0) + 1 };
    });

    if (selectedSlot >= nextCount) {
      setSelectedSlot(nextCount - 1);
    }
  }, [slots.length, selectedSlot]);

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
        const regions = computeCardRegions(
          { id: slotId, label: '', xMm, yMm, widthMm, heightMm },
          cur.cardText,
        );
        const placement = computePlacement(
          regions.photoRect.widthMm,
          regions.photoRect.heightMm,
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
      const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
      let w = targetW;
      let h = targetH;

      // Auto-orient standard sizes (e.g. 18x24, 20x25, A4) when clicked in landscape so they fit 297x210
      if ((w > sheetW || h > sheetH) && h <= sheetW && w <= sheetH) {
        w = targetH;
        h = targetW;
      }
      w = Math.min(w, sheetW);
      h = Math.min(h, sheetH);

      const currentSlot = slots[slotId] ?? slots[0];
      const cx = currentSlot.xMm + currentSlot.widthMm / 2;
      const cy = currentSlot.yMm + currentSlot.heightMm / 2;
      const nextX = Math.min(Math.max(0, cx - w / 2), sheetW - w);
      const nextY = Math.min(Math.max(0, cy - h / 2), sheetH - h);
      handleResizeSlot(slotId, nextX, nextY, w, h);
    },
    [slots, sheetOrientation, handleResizeSlot],
  );

  const handleAutoPackSlots = useCallback(() => {
    const packed = autoPackSlots(
      slots,
      Math.min(10, Math.max(4, options.gapMm)),
      5,
      sheetOrientation,
    );
    setSlotOverrides((prev) => {
      const next = [...prev];
      for (let i = 0; i < packed.length; i++) {
        next[i] = packed[i];
      }
      return next;
    });
  }, [slots, options.gapMm, sheetOrientation]);

  const handleCenterSlot = useCallback(
    (slotId: number, axis: 'h' | 'v' | 'both') => {
      const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
      const slot = slots[slotId] ?? slots[0];
      const nextX =
        axis === 'h' || axis === 'both' ? (sheetW - slot.widthMm) / 2 : slot.xMm;
      const nextY =
        axis === 'v' || axis === 'both' ? (sheetH - slot.heightMm) / 2 : slot.yMm;
      handleMoveSlot(slotId, nextX, nextY);
    },
    [slots, sheetOrientation, handleMoveSlot],
  );

  const handleToggleSlotFrameOrientation = useCallback(
    (slotId: number) => {
      const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
      const currentSlot = slots[slotId] ?? slots[0];
      const swappedW = currentSlot.heightMm;
      const swappedH = currentSlot.widthMm;
      if (swappedW > sheetW + 1e-6 || swappedH > sheetH + 1e-6) {
        return;
      }

      const cx = currentSlot.xMm + currentSlot.widthMm / 2;
      const cy = currentSlot.yMm + currentSlot.heightMm / 2;
      const nextX = Math.min(Math.max(0, cx - swappedW / 2), sheetW - swappedW);
      const nextY = Math.min(Math.max(0, cy - swappedH / 2), sheetH - swappedH);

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
        const regions = computeCardRegions(
          {
            ...currentSlot,
            xMm: nextX,
            yMm: nextY,
            widthMm: swappedW,
            heightMm: swappedH,
          },
          cur.cardText,
        );
        const placement = computePlacement(
          regions.photoRect.widthMm,
          regions.photoRect.heightMm,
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
    [slots, sheetOrientation],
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
      const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
      e.preventDefault();
      handleMoveSlot(
        active.id,
        Math.min(Math.max(0, active.xMm + dx), sheetW - active.widthMm),
        Math.min(Math.max(0, active.yMm + dy), sheetH - active.heightMm),
      );
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dragMode, slots, selectedSlot, sheetOrientation, handleMoveSlot]);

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
            const preservedCardText = oldState?.cardText
              ? { ...oldState.cardText }
              : { ...DEFAULT_CARD_TEXT };
            const slotRect = slots[slotId] ?? slots[0];
            const regions = computeCardRegions(slotRect, preservedCardText);
            const autoRot = shouldAutoRotate(
              photo.naturalWidth,
              photo.naturalHeight,
              regions.photoRect.widthMm,
              regions.photoRect.heightMm,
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
              cardText: preservedCardText,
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
      const sourceRegions = computeCardRegions(sourceRect, sourceState.cardText);

      setSlotStates((prev) => {
        const next = [...prev];
        for (const targetRect of slots) {
          if (targetRect.id === fromSlot) continue;
          const old = next[targetRect.id];
          if (old?.photo) URL.revokeObjectURL(old.photo.objectUrl);
          if (old?.processedPhoto) URL.revokeObjectURL(old.processedPhoto.objectUrl);

          const duplicatedUrl = URL.createObjectURL(sourcePhoto.file);
          const copiedCardText = sourceState.cardText
            ? { ...sourceState.cardText }
            : { ...DEFAULT_CARD_TEXT };
          const targetRegions = computeCardRegions(targetRect, copiedCardText);
          const sameDims =
            Math.abs(sourceRegions.photoRect.widthMm - targetRegions.photoRect.widthMm) < 0.5 &&
            Math.abs(sourceRegions.photoRect.heightMm - targetRegions.photoRect.heightMm) < 0.5;
          const autoRot = shouldAutoRotate(
            sourcePhoto.naturalWidth,
            sourcePhoto.naturalHeight,
            targetRegions.photoRect.widthMm,
            targetRegions.photoRect.heightMm,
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
            cardText: copiedCardText,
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
        const regions = computeCardRegions(rect, cur.cardText);
        const placement = computePlacement(
          regions.photoRect.widthMm,
          regions.photoRect.heightMm,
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
        const regions = computeCardRegions(rect, cur.cardText);
        const placement = computePlacement(
          regions.photoRect.widthMm,
          regions.photoRect.heightMm,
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

  const handleCardTextChange = useCallback(
    (slotId: number, patch: Partial<CardTextConfig>) => {
      updateSlotState(slotId, (cur, rect) => {
        const nextCardText: CardTextConfig = {
          ...(cur.cardText ?? DEFAULT_CARD_TEXT),
          ...patch,
        };
        if (!cur.photo) {
          return {
            ...cur,
            cardText: nextCardText,
          };
        }
        const regions = computeCardRegions(rect, nextCardText);
        const placement = computePlacement(
          regions.photoRect.widthMm,
          regions.photoRect.heightMm,
          cur.photo.naturalWidth,
          cur.photo.naturalHeight,
          cur.fitMode,
          cur.zoom,
          cur.panXMm,
          cur.panYMm,
          cur.rotation,
        );
        return {
          ...cur,
          cardText: nextCardText,
          panXMm: placement.clampedPanX,
          panYMm: placement.clampedPanY,
        };
      });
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
          const regions = computeCardRegions(rect, state.cardText);
          const p = computePlacement(
            regions.photoRect.widthMm,
            regions.photoRect.heightMm,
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
      const regions = computeCardRegions(slot, state.cardText);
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
                Diagramação multi-tamanhos na folha A4 · Cartões com texto · Melhoria fotográfica e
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
            sheetOrientation={sheetOrientation}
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
            onCardTextChange={handleCardTextChange}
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
        sheetOrientation={sheetOrientation}
      />
    </>
  );
}

export default App;
