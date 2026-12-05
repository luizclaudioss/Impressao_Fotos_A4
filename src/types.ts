export type LayoutPresetId =
  | '2x-10x15'
  | '1x-10x15'
  | '1x-15x21'
  | '2x-15x21'
  | 'mixed-15x21-10x15';

export type FitMode = 'cover' | 'contain';

export type RotationDeg = 0 | 90 | 180 | 270;

export interface SlotRect {
  id: 0 | 1;
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface LoadedPhoto {
  file: File;
  name: string;
  mimeType: string;
  sizeBytes: number;
  objectUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  exifOrientation: number;
  convertedFromHeic?: boolean;
}

export interface SlotPhotoState {
  photo: LoadedPhoto | null;
  fitMode: FitMode;
  zoom: number;
  panXMm: number;
  panYMm: number;
  rotation: RotationDeg;
  autoRotated: boolean;
}

export interface SheetOptions {
  preset: LayoutPresetId;
  showCropMarks: boolean;
  gapMm: number;
  safeMarginFor2x15x21: boolean;
  single10x15Orientation: 'landscape' | 'portrait';
}

export interface LayoutPresetMeta {
  id: LayoutPresetId;
  title: string;
  subtitle: string;
  maxSlots: 1 | 2;
  note?: string;
}

export interface PlacementResult {
  effW: number;
  effH: number;
  baseScale: number;
  visW: number;
  visH: number;
  unrotW: number;
  unrotH: number;
  maxPanX: number;
  maxPanY: number;
  clampedPanX: number;
  clampedPanY: number;
  effectiveDpi: number;
  domRectPct: {
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
  };
}

export interface PdfDrawParams {
  slotXPt: number;
  slotYPt: number;
  slotWPt: number;
  slotHPt: number;
  cxPt: number;
  cyPt: number;
  dwPt: number;
  dhPt: number;
  drawXPt: number;
  drawYPt: number;
  rotateDegPdf: number;
  totalRotCw: number;
}

export interface DpiStatus {
  tier: 'excellent' | 'good' | 'fair' | 'low';
  label: string;
  description: string;
}

export type DragMode = 'move' | 'crop';

export interface SlotOverride {
  xMm: number;
  yMm: number;
  rotatedFrame?: boolean;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  posMm: number;
}

export interface SnapResult {
  xMm: number;
  yMm: number;
  guides: SnapGuide[];
}
