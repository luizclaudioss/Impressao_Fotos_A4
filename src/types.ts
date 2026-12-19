export type LayoutPresetId =
  | '2x-10x15'
  | '1x-10x15'
  | '1x-15x21'
  | '2x-15x21'
  | 'mixed-15x21-10x15'
  | '2x-13x18'
  | '4x-9x13'
  | '4x-7x10'
  | '6x-7x10'
  | '4x-9x9'
  | '8x-3x4'
  | '1x-18x24'
  | '1x-20x25'
  | '1x-a4'
  | 'custom-free';

export type LayoutPresetCategory = 'classics' | 'multi' | 'enlargements';

export type FitMode = 'cover' | 'contain';

export type RotationDeg = 0 | 90 | 180 | 270;

export type TargetDpiMode = 'native' | 300 | 600;

export type EnhancePresetId = 'none' | 'auto' | 'portrait' | 'vivid' | 'bw';

export type SheetOrientation = 'portrait' | 'landscape';

export type CardTextPosition = 'overlay' | 'above' | 'below';

export type CardFontId = 'script' | 'handwriting' | 'serif' | 'modern' | 'typewriter';

export type CardOverlayAlign = 'top' | 'center' | 'bottom';

export interface CardFontOption {
  id: CardFontId;
  label: string;
  sample: string;
  cssFamily: string;
}

export interface CardTextConfig {
  text: string;
  position: CardTextPosition;
  overlayAlign: CardOverlayAlign;
  fontId: CardFontId;
  color: string;
  fontSizePt: number;
  backdrop: boolean;
}

export interface CardRegions {
  hasText: boolean;
  position: CardTextPosition;
  photoRect: SlotRect;
  textRect: SlotRect;
  innerTextRect: SlotRect;
  bandHeightMm: number;
}

export interface FittedCardText {
  lines: string[];
  fontSizeMm: number;
  lineHeightMm: number;
  totalHeightMm: number;
}

export interface PhotoEnhancement {
  preset: EnhancePresetId;
  targetDpi: TargetDpiMode;
  brightness: number; // -40..40
  contrast: number;   // -40..40
  saturation: number; // -100..50
  warmth: number;     // -30..30
  sharpness: number;  // 0..100
  denoise: number;    // 0..100
}

export interface PhotoSizePreset {
  id: string;
  label: string;
  tag: string;
  widthMm: number;
  heightMm: number;
}

export interface SlotRect {
  id: number;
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

export interface ProcessedPhoto {
  file: File;
  objectUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  targetDpi: number;
  achievedDpi: number;
  upscaleFactor: number;
  signature: string;
}

export interface SlotPhotoState {
  photo: LoadedPhoto | null;
  processedPhoto?: ProcessedPhoto | null;
  isProcessing?: boolean;
  fitMode: FitMode;
  zoom: number;
  panXMm: number;
  panYMm: number;
  rotation: RotationDeg;
  autoRotated: boolean;
  enhancement?: PhotoEnhancement;
  cardText?: CardTextConfig;
}

export interface ExtraSlotSpec {
  widthMm: number;
  heightMm: number;
}

export interface SheetOptions {
  preset: LayoutPresetId;
  showCropMarks: boolean;
  showRulers?: boolean;
  gapMm: number;
  safeMarginFor2x15x21: boolean;
  single10x15Orientation: 'landscape' | 'portrait';
  customSlotCount?: number;
  sheetOrientation?: SheetOrientation;
  extraSlots?: ExtraSlotSpec[];
  trimmedBaseSlots?: number;
}

export interface LayoutPresetMeta {
  id: LayoutPresetId;
  category: LayoutPresetCategory;
  title: string;
  subtitle: string;
  maxSlots: number;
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

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export interface SlotOverride {
  xMm: number;
  yMm: number;
  widthMm?: number;
  heightMm?: number;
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
