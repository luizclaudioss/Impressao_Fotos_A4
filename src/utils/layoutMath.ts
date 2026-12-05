import type {
  DpiStatus,
  FitMode,
  LayoutPresetMeta,
  PdfDrawParams,
  PlacementResult,
  RotationDeg,
  SheetOptions,
  SlotOverride,
  SlotRect,
  SnapGuide,
  SnapResult,
} from '../types';
import { exifOrientationToCwDegrees } from './exif';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const MM_TO_PT = 72 / 25.4;

export const LAYOUT_PRESETS: LayoutPresetMeta[] = [
  {
    id: '2x-10x15',
    title: '2× Fotos 10×15 cm',
    subtitle: 'Duas fotos padrão na mesma A4',
    maxSlots: 2,
  },
  {
    id: '1x-10x15',
    title: '1× Foto 10×15 cm',
    subtitle: 'Uma foto centralizada na A4',
    maxSlots: 1,
  },
  {
    id: '1x-15x21',
    title: '1× Foto 15×21 cm',
    subtitle: 'Ampliação clássica 15×21 na A4',
    maxSlots: 1,
  },
  {
    id: '2x-15x21',
    title: '2× Fotos ~15×21 cm (A5)',
    subtitle: 'Duas fotos grandes por folha A4',
    maxSlots: 2,
    note: 'A folha A4 mede 21 × 29,7 cm; duas fotos exatas de 15 × 21 cm somariam 30 cm. Este modo usa 2× A5 (21 × 14,85 cm ou 20 × 14 cm com margem segura).',
  },
  {
    id: 'mixed-15x21-10x15',
    title: 'Misto: 15×21 + 10×15 cm',
    subtitle: 'Uma ampliação + uma foto padrão',
    maxSlots: 2,
    note: 'Combina 1 foto 21×15 cm (ou 20×14,3 cm com margem segura) e 1 foto 15×10 cm na mesma A4.',
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function computeSheetSlots(options: SheetOptions): SlotRect[] {
  const { preset, gapMm, safeMarginFor2x15x21, single10x15Orientation } = options;

  switch (preset) {
    case '2x-10x15': {
      const gap = clamp(gapMm, 0, 30);
      const w = 150;
      const h = 100;
      const x = (A4_WIDTH_MM - w) / 2; // 30 mm
      const totalH = h * 2 + gap;
      const startY = (A4_HEIGHT_MM - totalH) / 2;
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
          xMm: (A4_WIDTH_MM - w) / 2,
          yMm: (A4_HEIGHT_MM - h) / 2,
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '1x-15x21': {
      const w = 150;
      const h = 210;
      return [
        {
          id: 0,
          label: 'Foto 1 (15 × 21 cm)',
          xMm: (A4_WIDTH_MM - w) / 2, // 30 mm
          yMm: (A4_HEIGHT_MM - h) / 2, // 43.5 mm
          widthMm: w,
          heightMm: h,
        },
      ];
    }

    case '2x-15x21': {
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
      const w0 = safeMarginFor2x15x21 ? 200 : 210;
      const h0 = safeMarginFor2x15x21 ? (200 * 15) / 21 : 150; // ~142.857 or 150
      const w1 = 150;
      const h1 = 100;
      const gap = 10;
      const totalH = h0 + gap + h1;
      const startY = (A4_HEIGHT_MM - totalH) / 2;
      return [
        {
          id: 0,
          label: safeMarginFor2x15x21 ? 'Foto 1 (~14,3 × 20 cm)' : 'Foto 1 (15 × 21 cm)',
          xMm: (A4_WIDTH_MM - w0) / 2,
          yMm: startY,
          widthMm: w0,
          heightMm: h0,
        },
        {
          id: 1,
          label: 'Foto 2 (10 × 15 cm)',
          xMm: (A4_WIDTH_MM - w1) / 2,
          yMm: startY + h0 + gap,
          widthMm: w1,
          heightMm: h1,
        },
      ];
    }
  }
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
): PdfDrawParams {
  const slotXPt = slot.xMm * MM_TO_PT;
  const slotYPt = (A4_HEIGHT_MM - slot.yMm - slot.heightMm) * MM_TO_PT;
  const slotWPt = slot.widthMm * MM_TO_PT;
  const slotHPt = slot.heightMm * MM_TO_PT;

  const cxMm = slot.xMm + slot.widthMm / 2 + placement.clampedPanX;
  const cyMm = slot.yMm + slot.heightMm / 2 + placement.clampedPanY;
  const cxPt = cxMm * MM_TO_PT;
  const cyPt = (A4_HEIGHT_MM - cyMm) * MM_TO_PT;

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
      description: 'Ótima definição para papel fotográfico A4.',
    };
  }
  if (dpi >= 150) {
    return {
      tier: 'fair',
      label: `${Math.round(dpi)} DPI · Aceitável`,
      description: 'Boa para visualização à distância; evite zoom excessivo.',
    };
  }
  return {
    tier: 'low',
    label: `${Math.round(dpi)} DPI · Baixa`,
    description: 'Resolução limitada para este tamanho; pode parecer suave ao imprimir.',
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

function segmentValidOnSheet(seg: CropMarkSegment, slots: SlotRect[]): boolean {
  const minX = Math.min(seg.x1Mm, seg.x2Mm);
  const maxX = Math.max(seg.x1Mm, seg.x2Mm);
  const minY = Math.min(seg.y1Mm, seg.y2Mm);
  const maxY = Math.max(seg.y1Mm, seg.y2Mm);
  if (minX < 0 || maxX > A4_WIDTH_MM || minY < 0 || maxY > A4_HEIGHT_MM) {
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

export function computeCropMarkSegments(slots: SlotRect[]): CropMarkSegment[] {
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
      if (segmentValidOnSheet(hSeg, slots)) segments.push(hSeg);

      const vSeg: CropMarkSegment = {
        x1Mm: c.cx,
        y1Mm: c.cy + c.dy * offset,
        x2Mm: c.cx,
        y2Mm: c.cy + c.dy * (offset + length),
      };
      if (segmentValidOnSheet(vSeg, slots)) segments.push(vSeg);
    }
  }

  // Add subtle dashed cut line only when two full-width slots touch (e.g. A5 borderless)
  if (
    slots.length === 2 &&
    slots[0].widthMm >= A4_WIDTH_MM - 0.5 &&
    slots[1].widthMm >= A4_WIDTH_MM - 0.5
  ) {
    const seamGap = Math.abs(slots[1].yMm - (slots[0].yMm + slots[0].heightMm));
    if (seamGap < 0.5) {
      const y = slots[1].yMm;
      segments.push({
        x1Mm: 0,
        y1Mm: y,
        x2Mm: A4_WIDTH_MM,
        y2Mm: y,
        dashed: true,
      });
    }
  }

  return segments;
}

function normalizeZero(v: number): number {
  return v === 0 ? 0 : v;
}

export function applySlotOverrides(
  baseSlots: SlotRect[],
  overrides: [SlotOverride | null, SlotOverride | null],
): SlotRect[] {
  return baseSlots.map((slot) => {
    const ov = overrides[slot.id];
    if (!ov) return slot;

    let widthMm = slot.widthMm;
    let heightMm = slot.heightMm;
    if (
      ov.rotatedFrame &&
      slot.heightMm <= A4_WIDTH_MM + 1e-6 &&
      slot.widthMm <= A4_HEIGHT_MM + 1e-6
    ) {
      widthMm = slot.heightMm;
      heightMm = slot.widthMm;
    }

    const maxX = Math.max(0, A4_WIDTH_MM - widthMm);
    const maxY = Math.max(0, A4_HEIGHT_MM - heightMm);
    const xMm = normalizeZero(clamp(ov.xMm, 0, maxX));
    const yMm = normalizeZero(clamp(ov.yMm, 0, maxY));

    return {
      ...slot,
      xMm,
      yMm,
      widthMm,
      heightMm,
    };
  });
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
  slotId: 0 | 1,
  rawXMm: number,
  rawYMm: number,
  widthMm: number,
  heightMm: number,
  otherSlots: SlotRect[],
  options?: { thresholdMm?: number; disableSnap?: boolean },
): SnapResult {
  const maxX = Math.max(0, A4_WIDTH_MM - widthMm);
  const maxY = Math.max(0, A4_HEIGHT_MM - heightMm);

  if (options?.disableSnap) {
    return {
      xMm: normalizeZero(clamp(rawXMm, 0, maxX)),
      yMm: normalizeZero(clamp(rawYMm, 0, maxY)),
      guides: [],
    };
  }

  const thresholdMm = options?.thresholdMm ?? 2.5;

  const xCandidates: SnapCandidate[] = [
    { posMm: (A4_WIDTH_MM - widthMm) / 2, guideMm: A4_WIDTH_MM / 2 },
    { posMm: 5, guideMm: 5 },
    { posMm: A4_WIDTH_MM - 5 - widthMm, guideMm: A4_WIDTH_MM - 5 },
    { posMm: 0, guideMm: 0 },
    { posMm: A4_WIDTH_MM - widthMm, guideMm: A4_WIDTH_MM },
  ];

  const yCandidates: SnapCandidate[] = [
    { posMm: (A4_HEIGHT_MM - heightMm) / 2, guideMm: A4_HEIGHT_MM / 2 },
    { posMm: 5, guideMm: 5 },
    { posMm: A4_HEIGHT_MM - 5 - heightMm, guideMm: A4_HEIGHT_MM - 5 },
    { posMm: 0, guideMm: 0 },
    { posMm: A4_HEIGHT_MM - heightMm, guideMm: A4_HEIGHT_MM },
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
