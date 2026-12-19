import type {
  DpiStatus,
  ExtraSlotSpec,
  FitMode,
  LayoutPresetMeta,
  PdfDrawParams,
  PhotoEnhancement,
  PhotoSizePreset,
  PlacementResult,
  RotationDeg,
  SheetOptions,
  SheetOrientation,
  SlotOverride,
  SlotRect,
  SnapGuide,
  SnapResult,
} from '../types';
import { exifOrientationToCwDegrees } from './exif';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const MM_TO_PT = 72 / 25.4;
export const MIN_SLOT_SIZE_MM = 20;
export const MAX_CUSTOM_SLOTS = 20;

export function getSheetDimensions(
  sheetOrientation: SheetOrientation = 'portrait',
): { widthMm: number; heightMm: number } {
  if (sheetOrientation === 'landscape') {
    return { widthMm: A4_HEIGHT_MM, heightMm: A4_WIDTH_MM };
  }
  return { widthMm: A4_WIDTH_MM, heightMm: A4_HEIGHT_MM };
}

export const DEFAULT_ENHANCEMENT: PhotoEnhancement = {
  preset: 'none',
  targetDpi: 'native',
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  sharpness: 0,
  denoise: 0,
};

export const STANDARD_PHOTO_SIZES: PhotoSizePreset[] = [
  { id: '3x4', label: '3×4 cm', tag: 'Documento', widthMm: 30, heightMm: 40 },
  { id: '5x7', label: '5×7 cm', tag: 'Passaporte', widthMm: 50, heightMm: 70 },
  { id: '7x10', label: '7×10 cm', tag: 'Mini', widthMm: 70, heightMm: 100 },
  { id: '9x9', label: '9×9 cm', tag: 'Quadrada', widthMm: 90, heightMm: 90 },
  { id: '9x13', label: '9×13 cm', tag: '3R', widthMm: 90, heightMm: 130 },
  { id: '10x15', label: '10×15 cm', tag: '4R Padrão', widthMm: 150, heightMm: 100 },
  { id: '13x18', label: '13×18 cm', tag: '5R', widthMm: 180, heightMm: 130 },
  { id: '15x21', label: '15×21 cm', tag: '6R / A5', widthMm: 150, heightMm: 210 },
  { id: '18x24', label: '18×24 cm', tag: 'Retrato', widthMm: 180, heightMm: 240 },
  { id: '20x25', label: '20×25 cm', tag: '8×10"', widthMm: 200, heightMm: 250 },
  { id: 'a4-safe', label: '20×28,7 cm', tag: 'A4 Seguro', widthMm: 200, heightMm: 287 },
  { id: 'a4-full', label: '21×29,7 cm', tag: 'A4 Cheia', widthMm: 210, heightMm: 297 },
];

export const LAYOUT_PRESETS: LayoutPresetMeta[] = [
  // Clássicos
  {
    id: '2x-10x15',
    category: 'classics',
    title: '2× Fotos 10×15 cm',
    subtitle: 'Duas fotos padrão na mesma A4',
    maxSlots: 2,
  },
  {
    id: '1x-10x15',
    category: 'classics',
    title: '1× Foto 10×15 cm',
    subtitle: 'Uma foto centralizada na A4',
    maxSlots: 1,
  },
  {
    id: '1x-15x21',
    category: 'classics',
    title: '1× Foto 15×21 cm',
    subtitle: 'Ampliação clássica 15×21 na A4',
    maxSlots: 1,
  },
  {
    id: '2x-15x21',
    category: 'classics',
    title: '2× Fotos ~15×21 cm (A5)',
    subtitle: 'Duas fotos grandes por folha A4',
    maxSlots: 2,
    note: 'A folha A4 mede 21 × 29,7 cm; duas fotos exatas de 15 × 21 cm somariam 30 cm. Este modo usa 2× A5 (21 × 14,85 cm ou 20 × 14 cm com margem segura).',
  },
  {
    id: 'mixed-15x21-10x15',
    category: 'classics',
    title: 'Misto: 15×21 + 10×15 cm',
    subtitle: 'Uma ampliação + uma foto padrão',
    maxSlots: 2,
    note: 'Combina 1 foto 21×15 cm (ou 20×14,3 cm com margem segura) e 1 foto 15×10 cm na mesma A4.',
  },
  // Vários tamanhos & Grade
  {
    id: '2x-13x18',
    category: 'multi',
    title: '2× Fotos 13×18 cm (5R)',
    subtitle: 'Duas fotos intermediárias 13×18',
    maxSlots: 2,
  },
  {
    id: '4x-9x13',
    category: 'multi',
    title: '4× Fotos 9×13 cm (3R)',
    subtitle: 'Grade 2×2 para álbum compacto',
    maxSlots: 4,
  },
  {
    id: '4x-7x10',
    category: 'multi',
    title: '4× Mini Fotos 7×10 cm',
    subtitle: 'Ideal para carteira e murais',
    maxSlots: 4,
  },
  {
    id: '6x-7x10',
    category: 'multi',
    title: '6× Mini Fotos 7×10 cm',
    subtitle: 'Aproveitamento máximo (6 fotos 7×10 na A4)',
    maxSlots: 6,
  },
  {
    id: '4x-9x9',
    category: 'multi',
    title: '4× Quadradas 9×9 cm',
    subtitle: 'Formato quadrado estilo Instagram',
    maxSlots: 4,
  },
  {
    id: '8x-3x4',
    category: 'multi',
    title: '8× Fotos 3×4 cm (Doc.)',
    subtitle: 'Grade 4×2 para documentos/RG',
    maxSlots: 8,
    note: 'Carregue uma foto no Espaço 1 e clique em "Preencher todos" para gerar 8 cópias idênticas 3×4 cm.',
  },
  // Ampliações & Livre
  {
    id: '1x-18x24',
    category: 'enlargements',
    title: '1× Ampliação 18×24 cm',
    subtitle: 'Moldura de retrato grande',
    maxSlots: 1,
  },
  {
    id: '1x-20x25',
    category: 'enlargements',
    title: '1× Ampliação 20×25 cm',
    subtitle: 'Padrão internacional 8×10"',
    maxSlots: 1,
  },
  {
    id: '1x-a4',
    category: 'enlargements',
    title: '1× Folha A4 Inteira',
    subtitle: 'Pôster 21×29,7 cm (ou 5 mm margem)',
    maxSlots: 1,
  },
  {
    id: 'custom-free',
    category: 'enlargements',
    title: 'Livre / Multi-Tamanhos',
    subtitle: 'Misture tamanhos livres na A4',
    maxSlots: MAX_CUSTOM_SLOTS,
    note: 'Adicione até 20 fotos, redimensione pelos cantos ou escolha medidas exatas em cm para cada foto.',
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildGridSlots(
  cols: number,
  rows: number,
  wMm: number,
  hMm: number,
  gapMm: number,
  sizeLabel: string,
  sheetW = A4_WIDTH_MM,
  sheetH = A4_HEIGHT_MM,
): SlotRect[] {
  const maxGapX = cols > 1 ? Math.max(0, (sheetW - cols * wMm) / (cols - 1)) : 0;
  const maxGapY = rows > 1 ? Math.max(0, (sheetH - rows * hMm) / (rows - 1)) : 0;
  const gx = cols > 1 ? clamp(gapMm, 0, Math.min(20, maxGapX)) : 0;
  const gy = rows > 1 ? clamp(gapMm, 0, Math.min(20, maxGapY)) : 0;

  const totalW = cols * wMm + (cols - 1) * gx;
  const totalH = rows * hMm + (rows - 1) * gy;
  const startX = (sheetW - totalW) / 2;
  const startY = (sheetH - totalH) / 2;

  const result: SlotRect[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      result.push({
        id: idx,
        label: `Foto ${idx + 1} (${sizeLabel})`,
        xMm: startX + c * (wMm + gx),
        yMm: startY + r * (hMm + gy),
        widthMm: wMm,
        heightMm: hMm,
      });
      idx++;
    }
  }
  return result;
}

function rectsOverlap(
  a: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  b: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  eps = 0.25,
): boolean {
  const separatedX = a.xMm + a.widthMm <= b.xMm + eps || b.xMm + b.widthMm <= a.xMm + eps;
  const separatedY = a.yMm + a.heightMm <= b.yMm + eps || b.yMm + b.heightMm <= a.yMm + eps;
  return !(separatedX || separatedY);
}

function sameUnorderedSize(w1: number, h1: number, w2: number, h2: number): boolean {
  const tol = 0.5;
  return (
    (Math.abs(w1 - w2) <= tol && Math.abs(h1 - h2) <= tol) ||
    (Math.abs(w1 - h2) <= tol && Math.abs(h1 - w2) <= tol)
  );
}

function tryBuildOptimalUniformGrid(
  count: number,
  wMm: number,
  hMm: number,
  gapMm: number,
  sheetW: number,
  sheetH: number,
  sizeLabel: string,
): SlotRect[] | null {
  const orientations: Array<{ w: number; h: number }> = [{ w: wMm, h: hMm }];
  if (Math.abs(wMm - hMm) > 0.5) {
    orientations.push({ w: hMm, h: wMm });
  }

  let best: {
    cols: number;
    rows: number;
    w: number;
    h: number;
    minSlack: number;
    totalSlack: number;
  } | null = null;

  for (const ori of orientations) {
    const maxCols = Math.floor((sheetW + 1e-6) / ori.w);
    const maxRows = Math.floor((sheetH + 1e-6) / ori.h);
    if (maxCols < 1 || maxRows < 1 || maxCols * maxRows < count) continue;

    for (let cols = 1; cols <= maxCols; cols++) {
      const rows = Math.ceil(count / cols);
      if (rows > maxRows) continue;
      const slackX = sheetW - cols * ori.w;
      const slackY = sheetH - rows * ori.h;
      const minSlack = Math.min(slackX, slackY);
      const totalSlack = slackX + slackY;

      if (
        !best ||
        minSlack > best.minSlack + 1e-6 ||
        (Math.abs(minSlack - best.minSlack) <= 1e-6 && totalSlack > best.totalSlack + 1e-6)
      ) {
        best = { cols, rows, w: ori.w, h: ori.h, minSlack, totalSlack };
      }
    }
  }

  if (!best) return null;

  const { cols, rows, w, h } = best;
  const maxGapX = cols > 1 ? Math.max(0, (sheetW - cols * w) / (cols - 1)) : 0;
  const maxGapY = rows > 1 ? Math.max(0, (sheetH - rows * h) / (rows - 1)) : 0;
  const gx = cols > 1 ? clamp(gapMm, 0, Math.min(12, maxGapX)) : 0;
  const gy = rows > 1 ? clamp(gapMm, 0, Math.min(12, maxGapY)) : 0;

  const totalH = rows * h + (rows - 1) * gy;
  const startY = Math.max(0, (sheetH - totalH) / 2);

  const slots: SlotRect[] = [];
  for (let r = 0; r < rows; r++) {
    const itemsInRow = Math.min(cols, count - r * cols);
    const rowW = itemsInRow * w + Math.max(0, itemsInRow - 1) * gx;
    const startX = Math.max(0, (sheetW - rowW) / 2);
    for (let c = 0; c < itemsInRow; c++) {
      const idx = slots.length;
      slots.push({
        id: idx,
        label: `Foto ${idx + 1} (${sizeLabel})`,
        xMm: normalizeZero(clamp(startX + c * (w + gx), 0, sheetW - w)),
        yMm: normalizeZero(clamp(startY + r * (h + gy), 0, sheetH - h)),
        widthMm: w,
        heightMm: h,
      });
    }
  }

  return slots;
}

/**
 * Finds a clean non-overlapping placement inside the A4 sheet for a newly added slot.
 * Tries both orientations before falling back to a visible offset within sheet bounds.
 */
export function placeExtraSlot(
  existing: SlotRect[],
  widthMm: number,
  heightMm: number,
  gapMm: number,
  sheetOrientation: SheetOrientation = 'portrait',
): { xMm: number; yMm: number; widthMm: number; heightMm: number } {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const gap = clamp(gapMm, 2, 12);
  const margin = 5;

  const orientations: Array<{ w: number; h: number }> = [
    { w: clamp(widthMm, MIN_SLOT_SIZE_MM, sheetW), h: clamp(heightMm, MIN_SLOT_SIZE_MM, sheetH) },
  ];
  if (Math.abs(widthMm - heightMm) > 0.5) {
    orientations.push({
      w: clamp(heightMm, MIN_SLOT_SIZE_MM, sheetW),
      h: clamp(widthMm, MIN_SLOT_SIZE_MM, sheetH),
    });
  }

  for (const { w, h } of orientations) {
    const candidates: Array<{ x: number; y: number }> = [];

    for (const s of existing) {
      candidates.push(
        { x: s.xMm + s.widthMm + gap, y: s.yMm },
        { x: s.xMm, y: s.yMm + s.heightMm + gap },
        { x: s.xMm - w - gap, y: s.yMm },
        { x: s.xMm, y: s.yMm - h - gap },
      );
    }

    const xs = [margin, ...new Set(existing.flatMap((s) => [s.xMm, s.xMm + s.widthMm + gap]))]
      .filter((x) => x >= 0 && x <= sheetW - w + 1e-6)
      .sort((a, b) => a - b);
    const ys = [margin, ...new Set(existing.flatMap((s) => [s.yMm, s.yMm + s.heightMm + gap]))]
      .filter((y) => y >= 0 && y <= sheetH - h + 1e-6)
      .sort((a, b) => a - b);

    for (const y of ys) {
      for (const x of xs) {
        candidates.push({ x, y });
      }
    }

    for (let y = margin; y <= sheetH - h + 1e-6; y += 10) {
      for (let x = margin; x <= sheetW - w + 1e-6; x += 10) {
        candidates.push({ x, y });
      }
    }

    for (const cand of candidates) {
      if (cand.x < -1e-6 || cand.y < -1e-6) continue;
      if (cand.x + w > sheetW + 1e-6 || cand.y + h > sheetH + 1e-6) continue;
      const box = {
        xMm: normalizeZero(clamp(cand.x, 0, sheetW - w)),
        yMm: normalizeZero(clamp(cand.y, 0, sheetH - h)),
        widthMm: w,
        heightMm: h,
      };
      if (!existing.some((s) => rectsOverlap(box, s))) {
        return box;
      }
    }
  }

  // Fallback when sheet is physically saturated: visible staggered offset within bounds
  const w = orientations[0].w;
  const h = orientations[0].h;
  const offset = (existing.length * 6) % 36;
  return {
    xMm: normalizeZero(clamp(margin + offset, 0, sheetW - w)),
    yMm: normalizeZero(clamp(margin + offset, 0, sheetH - h)),
    widthMm: w,
    heightMm: h,
  };
}

function computeBasePresetSlots(options: SheetOptions): SlotRect[] {
  const { preset, gapMm, safeMarginFor2x15x21, single10x15Orientation } = options;
  const isLandscape = options.sheetOrientation === 'landscape';
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(options.sheetOrientation);

  switch (preset) {
    case '2x-10x15': {
      const gap = clamp(gapMm, 0, 30);
      if (isLandscape) {
        const w = 100;
        const h = 150;
        const totalW = w * 2 + gap;
        const startX = (sheetW - totalW) / 2;
        const y = (sheetH - h) / 2;
        return [
          { id: 0, label: 'Foto 1 (10 × 15 cm)', xMm: startX, yMm: y, widthMm: w, heightMm: h },
          { id: 1, label: 'Foto 2 (10 × 15 cm)', xMm: startX + w + gap, yMm: y, widthMm: w, heightMm: h },
        ];
      }
      const w = 150;
      const h = 100;
      const x = (sheetW - w) / 2; // 30 mm
      const totalH = h * 2 + gap;
      const startY = (sheetH - totalH) / 2;
      return [
        { id: 0, label: 'Foto 1 (10 × 15 cm)', xMm: x, yMm: startY, widthMm: w, heightMm: h },
        { id: 1, label: 'Foto 2 (10 × 15 cm)', xMm: x, yMm: startY + h + gap, widthMm: w, heightMm: h },
      ];
    }

    case '1x-10x15': {
      const w = single10x15Orientation === 'landscape' ? 150 : 100;
      const h = single10x15Orientation === 'landscape' ? 100 : 150;
      return [
        {
          id: 0,
          label: 'Foto 1 (10 × 15 cm)',
          xMm: (sheetW - w) / 2,
          yMm: (sheetH - h) / 2,
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '1x-15x21': {
      const w = isLandscape ? 210 : 150;
      const h = isLandscape ? 150 : 210;
      return [
        {
          id: 0,
          label: 'Foto 1 (15 × 21 cm)',
          xMm: (sheetW - w) / 2,
          yMm: (sheetH - h) / 2,
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '2x-15x21': {
      if (isLandscape) {
        if (safeMarginFor2x15x21) {
          const w = 140;
          const h = 200;
          return [
            { id: 0, label: 'Foto 1 (~14 × 20 cm)', xMm: 5, yMm: 5, widthMm: w, heightMm: h },
            { id: 1, label: 'Foto 2 (~14 × 20 cm)', xMm: 152, yMm: 5, widthMm: w, heightMm: h },
          ];
        }
        return [
          { id: 0, label: 'Foto 1 (A5 · 14,85 × 21 cm)', xMm: 0, yMm: 0, widthMm: 148.5, heightMm: 210 },
          { id: 1, label: 'Foto 2 (A5 · 14,85 × 21 cm)', xMm: 148.5, yMm: 0, widthMm: 148.5, heightMm: 210 },
        ];
      }
      if (safeMarginFor2x15x21) {
        const w = 200;
        const h = 140;
        const x = 5;
        return [
          { id: 0, label: 'Foto 1 (~14 × 20 cm)', xMm: x, yMm: 5, widthMm: w, heightMm: h },
          { id: 1, label: 'Foto 2 (~14 × 20 cm)', xMm: x, yMm: 152, widthMm: w, heightMm: h },
        ];
      }
      return [
        { id: 0, label: 'Foto 1 (A5 · 14,85 × 21 cm)', xMm: 0, yMm: 0, widthMm: 210, heightMm: 148.5 },
        { id: 1, label: 'Foto 2 (A5 · 14,85 × 21 cm)', xMm: 0, yMm: 148.5, widthMm: 210, heightMm: 148.5 },
      ];
    }

    case 'mixed-15x21-10x15': {
      if (isLandscape) {
        const w0 = safeMarginFor2x15x21 ? (200 * 15) / 21 : 150;
        const h0 = safeMarginFor2x15x21 ? 200 : 210;
        const w1 = 100;
        const h1 = 150;
        const gap = 10;
        const totalW = w0 + gap + w1;
        const startX = (sheetW - totalW) / 2;
        return [
          {
            id: 0,
            label: safeMarginFor2x15x21 ? 'Foto 1 (~14,3 × 20 cm)' : 'Foto 1 (15 × 21 cm)',
            xMm: startX,
            yMm: (sheetH - h0) / 2,
            widthMm: w0,
            heightMm: h0,
          },
          {
            id: 1,
            label: 'Foto 2 (10 × 15 cm)',
            xMm: startX + w0 + gap,
            yMm: (sheetH - h1) / 2,
            widthMm: w1,
            heightMm: h1,
          },
        ];
      }
      const w0 = safeMarginFor2x15x21 ? 200 : 210;
      const h0 = safeMarginFor2x15x21 ? (200 * 15) / 21 : 150; // ~142.857 or 150
      const w1 = 150;
      const h1 = 100;
      const gap = 10;
      const totalH = h0 + gap + h1;
      const startY = (sheetH - totalH) / 2;
      return [
        {
          id: 0,
          label: safeMarginFor2x15x21 ? 'Foto 1 (~14,3 × 20 cm)' : 'Foto 1 (15 × 21 cm)',
          xMm: (sheetW - w0) / 2,
          yMm: startY,
          widthMm: w0,
          heightMm: h0,
        },
        {
          id: 1,
          label: 'Foto 2 (10 × 15 cm)',
          xMm: (sheetW - w1) / 2,
          yMm: startY + h0 + gap,
          widthMm: w1,
          heightMm: h1,
        },
      ];
    }

    case '2x-13x18': {
      const gap = clamp(gapMm, 0, 24);
      if (isLandscape) {
        const w = 130;
        const h = 180;
        const totalW = w * 2 + gap;
        const startX = (sheetW - totalW) / 2;
        const y = (sheetH - h) / 2;
        return [
          { id: 0, label: 'Foto 1 (13 × 18 cm)', xMm: startX, yMm: y, widthMm: w, heightMm: h },
          { id: 1, label: 'Foto 2 (13 × 18 cm)', xMm: startX + w + gap, yMm: y, widthMm: w, heightMm: h },
        ];
      }
      const w = 180;
      const h = 130;
      const x = (sheetW - w) / 2;
      const totalH = h * 2 + gap;
      const startY = (sheetH - totalH) / 2;
      return [
        { id: 0, label: 'Foto 1 (13 × 18 cm)', xMm: x, yMm: startY, widthMm: w, heightMm: h },
        { id: 1, label: 'Foto 2 (13 × 18 cm)', xMm: x, yMm: startY + h + gap, widthMm: w, heightMm: h },
      ];
    }

    case '4x-9x13':
      return isLandscape
        ? buildGridSlots(2, 2, 130, 90, Math.min(gapMm, 12), '9 × 13 cm', sheetW, sheetH)
        : buildGridSlots(2, 2, 90, 130, Math.min(gapMm, 12), '9 × 13 cm', sheetW, sheetH);

    case '4x-7x10':
      return isLandscape
        ? buildGridSlots(2, 2, 100, 70, gapMm, '7 × 10 cm', sheetW, sheetH)
        : buildGridSlots(2, 2, 70, 100, gapMm, '7 × 10 cm', sheetW, sheetH);

    case '6x-7x10':
      return isLandscape
        ? buildGridSlots(3, 2, 70, 100, Math.min(gapMm, 10), '7 × 10 cm', sheetW, sheetH)
        : buildGridSlots(2, 3, 100, 70, Math.min(gapMm, 10), '7 × 10 cm', sheetW, sheetH);

    case '4x-9x9':
      return buildGridSlots(2, 2, 90, 90, Math.min(gapMm, 16), '9 × 9 cm', sheetW, sheetH);

    case '8x-3x4':
      return buildGridSlots(4, 2, 30, 40, Math.min(gapMm, 14), '3 × 4 cm', sheetW, sheetH);

    case '1x-18x24': {
      const w = isLandscape ? 240 : 180;
      const h = isLandscape ? 180 : 240;
      return [
        {
          id: 0,
          label: 'Foto 1 (18 × 24 cm)',
          xMm: (sheetW - w) / 2,
          yMm: (sheetH - h) / 2,
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '1x-20x25': {
      const w = isLandscape ? 250 : 200;
      const h = isLandscape ? 200 : 250;
      return [
        {
          id: 0,
          label: 'Foto 1 (20 × 25 cm)',
          xMm: (sheetW - w) / 2,
          yMm: (sheetH - h) / 2,
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '1x-a4': {
      if (safeMarginFor2x15x21) {
        const w = sheetW - 10;
        const h = sheetH - 10;
        return [
          {
            id: 0,
            label: isLandscape
              ? 'Foto 1 (A4 Seguro · 28,7 × 20 cm)'
              : 'Foto 1 (A4 Seguro · 20 × 28,7 cm)',
            xMm: 5,
            yMm: 5,
            widthMm: w,
            heightMm: h,
          },
        ];
      }
      return [
        {
          id: 0,
          label: isLandscape
            ? 'Foto 1 (A4 Cheia · 29,7 × 21 cm)'
            : 'Foto 1 (A4 Cheia · 21 × 29,7 cm)',
          xMm: 0,
          yMm: 0,
          widthMm: sheetW,
          heightMm: sheetH,
        },
      ];
    }

    case 'custom-free': {
      const count = clamp(options.customSlotCount ?? 2, 1, MAX_CUSTOM_SLOTS);
      const slots: SlotRect[] = [];
      const defaultW = isLandscape
        ? count <= 2
          ? 100
          : count <= 4
            ? 100
            : 60
        : count <= 2
          ? 150
          : count <= 4
            ? 90
            : 60;
      const defaultH = isLandscape
        ? count <= 2
          ? 150
          : count <= 4
            ? 70
            : 55
        : count <= 2
          ? 100
          : count <= 4
            ? 130
            : 80;
      const cols = isLandscape
        ? count <= 2
          ? count
          : count <= 4
            ? 2
            : 4
        : count === 1
          ? 1
          : count <= 2
            ? 1
            : count <= 4
              ? 2
              : 3;
      const rows = Math.ceil(count / cols);
      const gap = 8;
      const totalW = cols * defaultW + (cols - 1) * gap;
      const totalH = rows * defaultH + (rows - 1) * gap;
      const startX = Math.max(5, (sheetW - totalW) / 2);
      const startY = Math.max(5, (sheetH - totalH) / 2);
      for (let i = 0; i < count; i++) {
        const c = i % cols;
        const r = Math.floor(i / cols);
        slots.push({
          id: i,
          label: `Foto ${i + 1} (${formatSizeLabel(defaultW, defaultH)})`,
          xMm: clamp(startX + c * (defaultW + gap), 0, sheetW - defaultW),
          yMm: clamp(startY + r * (defaultH + gap), 0, sheetH - defaultH),
          widthMm: defaultW,
          heightMm: defaultH,
        });
      }
      return slots;
    }
  }
}

export function computeSheetSlots(options: SheetOptions): SlotRect[] {
  const base = computeBasePresetSlots(options);
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(options.sheetOrientation);

  let current = base;
  const trim = options.trimmedBaseSlots ?? 0;
  if (options.preset !== 'custom-free' && trim > 0) {
    const keepCount = Math.max(1, base.length - trim);
    current = base.slice(0, keepCount);
  }

  const rawExtras: ExtraSlotSpec[] = options.extraSlots ?? [];
  if (rawExtras.length === 0) {
    return current;
  }

  const allowedExtraCount = Math.max(0, MAX_CUSTOM_SLOTS - current.length);
  const extras = rawExtras.slice(0, allowedExtraCount);
  if (extras.length === 0) {
    return current;
  }

  const refW = current[0].widthMm;
  const refH = current[0].heightMm;
  const allUniform =
    current.every((s) => sameUnorderedSize(s.widthMm, s.heightMm, refW, refH)) &&
    extras.every((e) => sameUnorderedSize(e.widthMm, e.heightMm, refW, refH));

  if (allUniform) {
    const sizeLabel = formatSizeLabel(Math.min(refW, refH), Math.max(refW, refH));
    const uniformGrid = tryBuildOptimalUniformGrid(
      current.length + extras.length,
      refW,
      refH,
      options.gapMm,
      sheetW,
      sheetH,
      sizeLabel,
    );
    if (uniformGrid) {
      return uniformGrid;
    }
  }

  const result = current.map((s) => ({ ...s }));
  for (const ext of extras) {
    const placement = placeExtraSlot(
      result,
      ext.widthMm,
      ext.heightMm,
      options.gapMm,
      options.sheetOrientation,
    );
    const id = result.length;
    result.push({
      id,
      label: `Foto ${id + 1} (${formatSizeLabel(placement.widthMm, placement.heightMm)})`,
      xMm: placement.xMm,
      yMm: placement.yMm,
      widthMm: placement.widthMm,
      heightMm: placement.heightMm,
    });
  }
  return result;
}

export function shouldAutoRotate(
  natW: number,
  natH: number,
  slotW: number,
  slotH: number,
): boolean {
  if (Math.abs(natW - natH) <= 10 || Math.abs(slotW - slotH) <= 0.5) {
    return false;
  }
  return natW > natH !== slotW > slotH;
}

export function computePlacement(
  slotW: number,
  slotH: number,
  natW: number,
  natH: number,
  fitMode: FitMode,
  zoom: number,
  panXMm: number,
  panYMm: number,
  rotation: RotationDeg,
): PlacementResult {
  const swapped = rotation === 90 || rotation === 270;
  const effW = swapped ? natH : natW;
  const effH = swapped ? natW : natH;

  const scaleX = slotW / effW;
  const scaleY = slotH / effH;
  const baseScale = fitMode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

  const safeZoom = clamp(zoom, 1, 5);
  const scale = baseScale * safeZoom;

  const visW = effW * scale;
  const visH = effH * scale;
  const unrotW = natW * scale;
  const unrotH = natH * scale;

  const maxPanX = Math.max(0, (visW - slotW) / 2);
  const maxPanY = Math.max(0, (visH - slotH) / 2);
  const rawPanX = clamp(panXMm, -maxPanX, maxPanX);
  const rawPanY = clamp(panYMm, -maxPanY, maxPanY);
  const clampedPanX = rawPanX === 0 ? 0 : rawPanX;
  const clampedPanY = rawPanY === 0 ? 0 : rawPanY;

  const effectiveDpi = 25.4 / scale;

  const centerXPct = ((slotW / 2 + clampedPanX) / slotW) * 100;
  const centerYPct = ((slotH / 2 + clampedPanY) / slotH) * 100;
  const widthPct = (unrotW / slotW) * 100;
  const heightPct = (unrotH / slotH) * 100;

  return {
    effW,
    effH,
    baseScale,
    visW,
    visH,
    unrotW,
    unrotH,
    maxPanX,
    maxPanY,
    clampedPanX,
    clampedPanY,
    effectiveDpi,
    domRectPct: {
      leftPct: centerXPct - widthPct / 2,
      topPct: centerYPct - heightPct / 2,
      widthPct,
      heightPct,
    },
  };
}

export function computePdfDrawParams(
  slot: SlotRect,
  placement: PlacementResult,
  exifOrientation: number,
  userRotation: RotationDeg,
  sheetOrientation: SheetOrientation = 'portrait',
): PdfDrawParams {
  const { heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const slotXPt = slot.xMm * MM_TO_PT;
  const slotYPt = (sheetH - slot.yMm - slot.heightMm) * MM_TO_PT;
  const slotWPt = slot.widthMm * MM_TO_PT;
  const slotHPt = slot.heightMm * MM_TO_PT;

  const cxMm = slot.xMm + slot.widthMm / 2 + placement.clampedPanX;
  const cyMm = slot.yMm + slot.heightMm / 2 + placement.clampedPanY;
  const cxPt = cxMm * MM_TO_PT;
  const cyPt = (sheetH - cyMm) * MM_TO_PT;

  const exifCw = exifOrientationToCwDegrees(exifOrientation) ?? 0;
  const totalRotCw = (exifCw + userRotation) % 360;

  // Embedded raw JPEG/PNG dimensions before EXIF rotation:
  const rawSwappedByExif = exifCw === 90 || exifCw === 270;
  const dwPt = (rawSwappedByExif ? placement.unrotH : placement.unrotW) * MM_TO_PT;
  const dhPt = (rawSwappedByExif ? placement.unrotW : placement.unrotH) * MM_TO_PT;

  const rotateDegPdf = -totalRotCw;
  const theta = (rotateDegPdf * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  const drawXPt = cxPt + (-dwPt / 2) * cos - (-dhPt / 2) * sin;
  const drawYPt = cyPt + (-dwPt / 2) * sin + (-dhPt / 2) * cos;

  return {
    slotXPt,
    slotYPt,
    slotWPt,
    slotHPt,
    cxPt,
    cyPt,
    dwPt,
    dhPt,
    drawXPt,
    drawYPt,
    rotateDegPdf,
    totalRotCw,
  };
}

export function getDpiStatus(dpi: number): DpiStatus {
  if (dpi >= 300) {
    return {
      tier: 'excellent',
      label: `${Math.round(dpi)} DPI · Excelente`,
      description: 'Nitidez máxima para impressão fotográfica profissional.',
    };
  }
  if (dpi >= 200) {
    return {
      tier: 'good',
      label: `${Math.round(dpi)} DPI · Muito boa`,
      description: 'Ótima definição para papel fotográfico A4. Você pode elevar para 300 DPI.',
    };
  }
  if (dpi >= 150) {
    return {
      tier: 'fair',
      label: `${Math.round(dpi)} DPI · Aceitável`,
      description: 'Ative o aumento para 300 DPI em "Melhoria & DPI" para máxima nitidez.',
    };
  }
  return {
    tier: 'low',
    label: `${Math.round(dpi)} DPI · Baixa`,
    description: 'Resolução limitada para este tamanho; recomendamos ativar Super-Resolução 300 DPI.',
  };
}

export interface CropMarkSegment {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
  dashed?: boolean;
}

function pointInsideAnySlot(xMm: number, yMm: number, slots: SlotRect[]): boolean {
  const eps = 0.2;
  return slots.some(
    (s) =>
      xMm > s.xMm + eps &&
      xMm < s.xMm + s.widthMm - eps &&
      yMm > s.yMm + eps &&
      yMm < s.yMm + s.heightMm - eps,
  );
}

function segmentValidOnSheet(
  seg: CropMarkSegment,
  slots: SlotRect[],
  sheetW: number,
  sheetH: number,
): boolean {
  const minX = Math.min(seg.x1Mm, seg.x2Mm);
  const maxX = Math.max(seg.x1Mm, seg.x2Mm);
  const minY = Math.min(seg.y1Mm, seg.y2Mm);
  const maxY = Math.max(seg.y1Mm, seg.y2Mm);
  if (minX < 0 || maxX > sheetW || minY < 0 || maxY > sheetH) {
    return false;
  }
  const midX = (seg.x1Mm + seg.x2Mm) / 2;
  const midY = (seg.y1Mm + seg.y2Mm) / 2;
  return (
    !pointInsideAnySlot(seg.x1Mm, seg.y1Mm, slots) &&
    !pointInsideAnySlot(seg.x2Mm, seg.y2Mm, slots) &&
    !pointInsideAnySlot(midX, midY, slots)
  );
}

export function computeCropMarkSegments(
  slots: SlotRect[],
  sheetOrientation: SheetOrientation = 'portrait',
): CropMarkSegment[] {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const offset = 1.5;
  const length = 4.5;
  const segments: CropMarkSegment[] = [];

  for (const s of slots) {
    const corners = [
      { cx: s.xMm, cy: s.yMm, dx: -1, dy: -1 },
      { cx: s.xMm + s.widthMm, cy: s.yMm, dx: 1, dy: -1 },
      { cx: s.xMm, cy: s.yMm + s.heightMm, dx: -1, dy: 1 },
      { cx: s.xMm + s.widthMm, cy: s.yMm + s.heightMm, dx: 1, dy: 1 },
    ];

    for (const c of corners) {
      const hSeg: CropMarkSegment = {
        x1Mm: c.cx + c.dx * offset,
        y1Mm: c.cy,
        x2Mm: c.cx + c.dx * (offset + length),
        y2Mm: c.cy,
      };
      if (segmentValidOnSheet(hSeg, slots, sheetW, sheetH)) segments.push(hSeg);

      const vSeg: CropMarkSegment = {
        x1Mm: c.cx,
        y1Mm: c.cy + c.dy * offset,
        x2Mm: c.cx,
        y2Mm: c.cy + c.dy * (offset + length),
      };
      if (segmentValidOnSheet(vSeg, slots, sheetW, sheetH)) segments.push(vSeg);
    }
  }

  // Add subtle dashed cut line only when two full-width (portrait) or full-height (landscape) slots touch
  if (slots.length === 2) {
    if (slots[0].widthMm >= sheetW - 0.5 && slots[1].widthMm >= sheetW - 0.5) {
      const [top, bottom] = slots[0].yMm <= slots[1].yMm ? [slots[0], slots[1]] : [slots[1], slots[0]];
      const seamGap = Math.abs(bottom.yMm - (top.yMm + top.heightMm));
      if (seamGap < 0.5) {
        const y = bottom.yMm;
        segments.push({
          x1Mm: 0,
          y1Mm: y,
          x2Mm: sheetW,
          y2Mm: y,
          dashed: true,
        });
      }
    } else if (slots[0].heightMm >= sheetH - 0.5 && slots[1].heightMm >= sheetH - 0.5) {
      const [left, right] = slots[0].xMm <= slots[1].xMm ? [slots[0], slots[1]] : [slots[1], slots[0]];
      const seamGap = Math.abs(right.xMm - (left.xMm + left.widthMm));
      if (seamGap < 0.5) {
        const x = right.xMm;
        segments.push({
          x1Mm: x,
          y1Mm: 0,
          x2Mm: x,
          y2Mm: sheetH,
          dashed: true,
        });
      }
    }
  }

  return segments;
}

function normalizeZero(v: number): number {
  return v === 0 ? 0 : v;
}

function formatSizeLabel(wMm: number, hMm: number): string {
  const fmt = (mm: number) => (mm / 10).toFixed(1).replace('.0', '').replace('.', ',');
  return `${fmt(wMm)} × ${fmt(hMm)} cm`;
}

export function applySlotOverrides(
  baseSlots: SlotRect[],
  overrides: Array<SlotOverride | null | undefined>,
  sheetOrientation: SheetOrientation = 'portrait',
): SlotRect[] {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  return baseSlots.map((slot) => {
    const ov = overrides[slot.id];
    if (!ov) return slot;

    let widthMm = slot.widthMm;
    let heightMm = slot.heightMm;

    if (typeof ov.widthMm === 'number' && typeof ov.heightMm === 'number') {
      widthMm = clamp(ov.widthMm, MIN_SLOT_SIZE_MM, sheetW);
      heightMm = clamp(ov.heightMm, MIN_SLOT_SIZE_MM, sheetH);
    } else if (
      ov.rotatedFrame &&
      slot.heightMm <= sheetW + 1e-6 &&
      slot.widthMm <= sheetH + 1e-6
    ) {
      widthMm = slot.heightMm;
      heightMm = slot.widthMm;
    }

    const maxX = Math.max(0, sheetW - widthMm);
    const maxY = Math.max(0, sheetH - heightMm);
    const xMm = normalizeZero(clamp(ov.xMm, 0, maxX));
    const yMm = normalizeZero(clamp(ov.yMm, 0, maxY));

    const label =
      typeof ov.widthMm === 'number' && typeof ov.heightMm === 'number'
        ? `Foto ${slot.id + 1} (${formatSizeLabel(widthMm, heightMm)})`
        : slot.label;

    return {
      ...slot,
      label,
      xMm,
      yMm,
      widthMm,
      heightMm,
    };
  });
}

/**
 * Arranges arbitrarily sized slots neatly on the A4 sheet using centered shelf packing.
 */
export function autoPackSlots(
  slots: SlotRect[],
  gapMm = 8,
  marginMm = 5,
  sheetOrientation: SheetOrientation = 'portrait',
): SlotOverride[] {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);
  const usableW = sheetW - marginMm * 2;
  const rows: Array<{ items: SlotRect[]; width: number; height: number }> = [];

  let currentRow: SlotRect[] = [];
  let rowW = 0;
  let rowH = 0;

  for (const slot of slots) {
    const w = clamp(slot.widthMm, MIN_SLOT_SIZE_MM, sheetW);
    const h = clamp(slot.heightMm, MIN_SLOT_SIZE_MM, sheetH);
    const needed = currentRow.length === 0 ? w : rowW + gapMm + w;

    if (currentRow.length > 0 && needed > usableW) {
      rows.push({ items: currentRow, width: rowW, height: rowH });
      currentRow = [{ ...slot, widthMm: w, heightMm: h }];
      rowW = w;
      rowH = h;
    } else {
      currentRow.push({ ...slot, widthMm: w, heightMm: h });
      rowW = needed;
      rowH = Math.max(rowH, h);
    }
  }
  if (currentRow.length > 0) {
    rows.push({ items: currentRow, width: rowW, height: rowH });
  }

  const totalH =
    rows.reduce((sum, r) => sum + r.height, 0) + Math.max(0, rows.length - 1) * gapMm;
  let cursorY = Math.max(marginMm, (sheetH - totalH) / 2);

  const overrides: SlotOverride[] = new Array(slots.length);
  for (const row of rows) {
    let cursorX = Math.max(0, (sheetW - row.width) / 2);
    for (const item of row.items) {
      const yCenteredInRow = cursorY + (row.height - item.heightMm) / 2;
      overrides[item.id] = {
        xMm: normalizeZero(clamp(cursorX, 0, sheetW - item.widthMm)),
        yMm: normalizeZero(clamp(yCenteredInRow, 0, sheetH - item.heightMm)),
        widthMm: item.widthMm,
        heightMm: item.heightMm,
      };
      cursorX += item.widthMm + gapMm;
    }
    cursorY += row.height + gapMm;
  }

  return overrides;
}

interface SnapCandidate {
  posMm: number;
  guideMm: number;
}

function pickBestSnap(
  rawMm: number,
  maxMm: number,
  candidates: SnapCandidate[],
  thresholdMm: number,
): { valueMm: number; guideMm: number | null } {
  const clamped = normalizeZero(clamp(rawMm, 0, maxMm));
  let bestDist = thresholdMm + 1e-9;
  let bestPos = clamped;
  let bestGuide: number | null = null;

  for (const c of candidates) {
    if (c.posMm < -1e-6 || c.posMm > maxMm + 1e-6) continue;
    const validPos = normalizeZero(clamp(c.posMm, 0, maxMm));
    const dist = Math.abs(clamped - validPos);
    if (dist < bestDist) {
      bestDist = dist;
      bestPos = validPos;
      bestGuide = c.guideMm;
    }
  }

  return { valueMm: bestPos, guideMm: bestGuide };
}

export function snapSlotPosition(
  slotId: number,
  rawXMm: number,
  rawYMm: number,
  widthMm: number,
  heightMm: number,
  otherSlots: SlotRect[],
  options?: { thresholdMm?: number; disableSnap?: boolean; sheetOrientation?: SheetOrientation },
): SnapResult {
  const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(options?.sheetOrientation);
  const maxX = Math.max(0, sheetW - widthMm);
  const maxY = Math.max(0, sheetH - heightMm);

  if (options?.disableSnap) {
    return {
      xMm: normalizeZero(clamp(rawXMm, 0, maxX)),
      yMm: normalizeZero(clamp(rawYMm, 0, maxY)),
      guides: [],
    };
  }

  const thresholdMm = options?.thresholdMm ?? 2.5;

  const xCandidates: SnapCandidate[] = [
    { posMm: (sheetW - widthMm) / 2, guideMm: sheetW / 2 },
    { posMm: 5, guideMm: 5 },
    { posMm: sheetW - 5 - widthMm, guideMm: sheetW - 5 },
    { posMm: 0, guideMm: 0 },
    { posMm: sheetW - widthMm, guideMm: sheetW },
  ];

  const yCandidates: SnapCandidate[] = [
    { posMm: (sheetH - heightMm) / 2, guideMm: sheetH / 2 },
    { posMm: 5, guideMm: 5 },
    { posMm: sheetH - 5 - heightMm, guideMm: sheetH - 5 },
    { posMm: 0, guideMm: 0 },
    { posMm: sheetH - heightMm, guideMm: sheetH },
  ];

  for (const o of otherSlots) {
    if (o.id === slotId) continue;
    xCandidates.push(
      { posMm: o.xMm, guideMm: o.xMm },
      { posMm: o.xMm + o.widthMm - widthMm, guideMm: o.xMm + o.widthMm },
      { posMm: o.xMm + o.widthMm / 2 - widthMm / 2, guideMm: o.xMm + o.widthMm / 2 },
      { posMm: o.xMm + o.widthMm, guideMm: o.xMm + o.widthMm },
      { posMm: o.xMm - widthMm, guideMm: o.xMm },
    );
    yCandidates.push(
      { posMm: o.yMm, guideMm: o.yMm },
      { posMm: o.yMm + o.heightMm - heightMm, guideMm: o.yMm + o.heightMm },
      { posMm: o.yMm + o.heightMm / 2 - heightMm / 2, guideMm: o.yMm + o.heightMm / 2 },
      { posMm: o.yMm + o.heightMm, guideMm: o.yMm + o.heightMm },
      { posMm: o.yMm - heightMm, guideMm: o.yMm },
    );
  }

  const bestX = pickBestSnap(rawXMm, maxX, xCandidates, thresholdMm);
  const bestY = pickBestSnap(rawYMm, maxY, yCandidates, thresholdMm);

  const guides: SnapGuide[] = [];
  if (bestX.guideMm !== null) guides.push({ axis: 'x', posMm: bestX.guideMm });
  if (bestY.guideMm !== null) guides.push({ axis: 'y', posMm: bestY.guideMm });

  return {
    xMm: bestX.valueMm,
    yMm: bestY.valueMm,
    guides,
  };
}
