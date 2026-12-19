import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { LayoutPresetId, RotationDeg, SheetOptions, SlotPhotoState } from '../../types';
import { readJpegExifOrientation } from '../exif';
import { isHeicBuffer, isHeicFile } from '../heic';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  MAX_CUSTOM_SLOTS,
  MM_TO_PT,
  applySlotOverrides,
  autoPackSlots,
  computeCropMarkSegments,
  computePdfDrawParams,
  computePlacement,
  computeSheetSlots,
  getSheetDimensions,
  shouldAutoRotate,
  snapSlotPosition,
} from '../layoutMath';
import { DEFAULT_CARD_TEXT } from '../cardText';
import { generateA4Pdf } from '../pdfGenerator';

function buildSyntheticJpegExif(orientation: number, littleEndian: boolean): ArrayBuffer {
  // Minimal JPEG: SOI (2) + APP1 marker (2) + len (2) + "Exif\0\0" (6) + TIFF header (8) + IFD count (2) + 1 entry (12)
  const buf = new ArrayBuffer(2 + 2 + 2 + 6 + 8 + 2 + 12);
  const view = new DataView(buf);
  let o = 0;
  view.setUint16(o, 0xffd8, false); o += 2; // SOI
  view.setUint16(o, 0xffe1, false); o += 2; // APP1
  view.setUint16(o, 2 + 6 + 8 + 2 + 12, false); o += 2; // length
  // "Exif\0\0"
  view.setUint32(o, 0x45786966, false); o += 4;
  view.setUint16(o, 0x0000, false); o += 2;
  // TIFF header
  view.setUint16(o, littleEndian ? 0x4949 : 0x4d4d, false); o += 2;
  view.setUint16(o, 0x002a, littleEndian); o += 2;
  view.setUint32(o, 8, littleEndian); o += 4; // IFD0 immediately after 8-byte TIFF header
  // IFD0
  view.setUint16(o, 1, littleEndian); o += 2; // 1 entry
  view.setUint16(o, 0x0112, littleEndian); o += 2; // Orientation tag
  view.setUint16(o, 3, littleEndian); o += 2; // SHORT
  view.setUint32(o, 1, littleEndian); o += 4; // count 1
  view.setUint16(o, orientation, littleEndian); o += 2; // value
  view.setUint16(o, 0, littleEndian);
  return buf;
}

describe('computeSheetSlots', () => {
  const presets: LayoutPresetId[] = [
    '2x-10x15',
    '1x-10x15',
    '1x-15x21',
    '2x-15x21',
    'mixed-15x21-10x15',
    '2x-13x18',
    '4x-9x13',
    '4x-7x10',
    '6x-7x10',
    '4x-9x9',
    '8x-3x4',
    '1x-18x24',
    '1x-20x25',
    '1x-a4',
    'custom-free',
  ];

  it('keeps every slot strictly within A4 bounds (210 × 297 mm) across all presets', () => {
    for (const preset of presets) {
      for (const safeMarginFor2x15x21 of [true, false]) {
        for (const single10x15Orientation of ['landscape', 'portrait'] as const) {
          const opts: SheetOptions = {
            preset,
            showCropMarks: true,
            gapMm: 12,
            safeMarginFor2x15x21,
            single10x15Orientation,
            customSlotCount: 5,
          };
          const slots = computeSheetSlots(opts);
          expect(slots.length).toBeGreaterThanOrEqual(1);
          expect(slots.length).toBeLessThanOrEqual(MAX_CUSTOM_SLOTS);
          for (const slot of slots) {
            expect(slot.xMm).toBeGreaterThanOrEqual(0);
            expect(slot.yMm).toBeGreaterThanOrEqual(0);
            expect(slot.xMm + slot.widthMm).toBeLessThanOrEqual(A4_WIDTH_MM + 1e-6);
            expect(slot.yMm + slot.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + 1e-6);
          }
        }
      }
    }
  });

  it('supports custom per-slot width/height resizing and centered auto-packing', () => {
    const base = computeSheetSlots({
      preset: 'custom-free',
      showCropMarks: true,
      gapMm: 8,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      customSlotCount: 3,
    });

    const resized = applySlotOverrides(base, [
      { xMm: 10, yMm: 10, widthMm: 90, heightMm: 130 },
      { xMm: 10, yMm: 10, widthMm: 70, heightMm: 100 },
      { xMm: 10, yMm: 10, widthMm: 150, heightMm: 100 },
    ]);

    expect(resized[0].widthMm).toBe(90);
    expect(resized[0].heightMm).toBe(130);
    expect(resized[1].widthMm).toBe(70);
    expect(resized[2].widthMm).toBe(150);

    const packedOverrides = autoPackSlots(resized, 8, 5);
    const packed = applySlotOverrides(base, packedOverrides);
    for (const s of packed) {
      expect(s.xMm).toBeGreaterThanOrEqual(0);
      expect(s.yMm).toBeGreaterThanOrEqual(0);
      expect(s.xMm + s.widthMm).toBeLessThanOrEqual(A4_WIDTH_MM + 1e-6);
      expect(s.yMm + s.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + 1e-6);
    }
    // Slot 0 and 1 fit on row 1 (90+8+70 = 168 <= 200), slot 2 wraps to row 2
    expect(packed[2].yMm).toBeGreaterThan(packed[0].yMm + 100);
  });

  it('supports MAX_CUSTOM_SLOTS = 20 and universal extra/trimmed slots on any preset (including 6x 7x10)', () => {
    expect(MAX_CUSTOM_SLOTS).toBe(20);

    for (const sheetOrientation of ['portrait', 'landscape'] as const) {
      const { widthMm: sheetW, heightMm: sheetH } = getSheetDimensions(sheetOrientation);

      // 4x-7x10 + 2 extra 7x10 photos -> clean 6 non-overlapping slots
      const sixFromFour = computeSheetSlots({
        preset: '4x-7x10',
        showCropMarks: true,
        gapMm: 8,
        safeMarginFor2x15x21: true,
        single10x15Orientation: 'landscape',
        sheetOrientation,
        extraSlots: [
          { widthMm: 70, heightMm: 100 },
          { widthMm: 70, heightMm: 100 },
        ],
      });
      expect(sixFromFour).toHaveLength(6);
      for (let i = 0; i < sixFromFour.length; i++) {
        const a = sixFromFour[i];
        expect(a.xMm).toBeGreaterThanOrEqual(0);
        expect(a.yMm).toBeGreaterThanOrEqual(0);
        expect(a.xMm + a.widthMm).toBeLessThanOrEqual(sheetW + 1e-6);
        expect(a.yMm + a.heightMm).toBeLessThanOrEqual(sheetH + 1e-6);
        for (let j = i + 1; j < sixFromFour.length; j++) {
          const b = sixFromFour[j];
          const sepX = a.xMm + a.widthMm <= b.xMm + 0.1 || b.xMm + b.widthMm <= a.xMm + 0.1;
          const sepY = a.yMm + a.heightMm <= b.yMm + 0.1 || b.yMm + b.heightMm <= a.yMm + 0.1;
          expect(sepX || sepY).toBe(true);
        }
      }

      // Dedicated 6x-7x10 preset matches 6 non-overlapping slots
      const presetSix = computeSheetSlots({
        preset: '6x-7x10',
        showCropMarks: true,
        gapMm: 8,
        safeMarginFor2x15x21: true,
        single10x15Orientation: 'landscape',
        sheetOrientation,
      });
      expect(presetSix).toHaveLength(6);
      for (let i = 0; i < presetSix.length; i++) {
        const a = presetSix[i];
        expect(a.xMm).toBeGreaterThanOrEqual(0);
        expect(a.yMm).toBeGreaterThanOrEqual(0);
        expect(a.xMm + a.widthMm).toBeLessThanOrEqual(sheetW + 1e-6);
        expect(a.yMm + a.heightMm).toBeLessThanOrEqual(sheetH + 1e-6);
        for (let j = i + 1; j < presetSix.length; j++) {
          const b = presetSix[j];
          const sepX = a.xMm + a.widthMm <= b.xMm + 0.1 || b.xMm + b.widthMm <= a.xMm + 0.1;
          const sepY = a.yMm + a.heightMm <= b.yMm + 0.1 || b.yMm + b.heightMm <= a.yMm + 0.1;
          expect(sepX || sepY).toBe(true);
        }
      }
    }

    // 2x-10x15 + 1 extra -> 3 slots inside bounds
    const three10x15 = computeSheetSlots({
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 10,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      extraSlots: [{ widthMm: 150, heightMm: 100 }],
    });
    expect(three10x15).toHaveLength(3);
    for (const s of three10x15) {
      expect(s.xMm).toBeGreaterThanOrEqual(0);
      expect(s.yMm).toBeGreaterThanOrEqual(0);
      expect(s.xMm + s.widthMm).toBeLessThanOrEqual(A4_WIDTH_MM + 1e-6);
      expect(s.yMm + s.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + 1e-6);
    }

    // 6x-7x10 with trimmedBaseSlots: 1 -> 5 slots inside bounds
    const trimmedFive = computeSheetSlots({
      preset: '6x-7x10',
      showCropMarks: true,
      gapMm: 8,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      trimmedBaseSlots: 1,
    });
    expect(trimmedFive).toHaveLength(5);
    for (const s of trimmedFive) {
      expect(s.xMm).toBeGreaterThanOrEqual(0);
      expect(s.yMm).toBeGreaterThanOrEqual(0);
      expect(s.xMm + s.widthMm).toBeLessThanOrEqual(A4_WIDTH_MM + 1e-6);
      expect(s.yMm + s.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM + 1e-6);
    }
  });
});

describe('computePlacement', () => {
  it('computes exact DPI and DOM percentages', () => {
    // 3000×2000 px photo into 150×100 mm slot = 20 px/mm = 508 DPI at 1x zoom
    const p1 = computePlacement(150, 100, 3000, 2000, 'cover', 1, 20, -20, 0);
    expect(p1.effectiveDpi).toBeCloseTo(508, 3);
    expect(p1.clampedPanX).toBe(0);
    expect(p1.clampedPanY).toBe(0);
    expect(p1.domRectPct.leftPct).toBeCloseTo(0, 6);
    expect(p1.domRectPct.topPct).toBeCloseTo(0, 6);
    expect(p1.domRectPct.widthPct).toBeCloseTo(100, 6);
    expect(p1.domRectPct.heightPct).toBeCloseTo(100, 6);

    // At 2x zoom: half DPI (254 DPI), center shifted by pan/slot
    const p2 = computePlacement(150, 100, 3000, 2000, 'cover', 2, 30, -10, 0);
    expect(p2.effectiveDpi).toBeCloseTo(254, 3);
    expect(p2.maxPanX).toBeCloseTo(75, 6);
    expect(p2.maxPanY).toBeCloseTo(50, 6);
    expect(p2.clampedPanX).toBe(30);
    expect(p2.clampedPanY).toBe(-10);
    const centerPctX = p2.domRectPct.leftPct + p2.domRectPct.widthPct / 2;
    const centerPctY = p2.domRectPct.topPct + p2.domRectPct.heightPct / 2;
    expect(centerPctX).toBeCloseTo(50 + (30 / 150) * 100, 6);
    expect(centerPctY).toBeCloseTo(50 + (-10 / 100) * 100, 6);
  });

  it('auto-rotates mismatched orientation photos', () => {
    expect(shouldAutoRotate(3000, 4000, 150, 100)).toBe(true);
    expect(shouldAutoRotate(4000, 3000, 150, 100)).toBe(false);
    expect(shouldAutoRotate(2000, 2000, 150, 100)).toBe(false);
  });
});

describe('readJpegExifOrientation', () => {
  it('reads little-endian and big-endian orientations 1, 3, 6, 8 and defaults non-JPEG to 1', () => {
    for (const ori of [1, 3, 6, 8]) {
      expect(readJpegExifOrientation(buildSyntheticJpegExif(ori, true))).toBe(ori);
      expect(readJpegExifOrientation(buildSyntheticJpegExif(ori, false))).toBe(ori);
    }
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    expect(readJpegExifOrientation(pngHeader)).toBe(1);
  });
});

describe('computePdfDrawParams', () => {
  it('maps rotated corners to the exact visual bounding box for all EXIF × userRotation combinations', () => {
    const slot = { id: 0 as const, label: 'Slot', xMm: 30, yMm: 42.5, widthMm: 150, heightMm: 100 };
    const exifOrientations = [1, 3, 6, 8];
    const userRotations: RotationDeg[] = [0, 90, 180, 270];

    for (const exifOri of exifOrientations) {
      for (const userRot of userRotations) {
        const placement = computePlacement(
          slot.widthMm,
          slot.heightMm,
          4000,
          2500,
          'cover',
          1.4,
          7,
          -5,
          userRot,
        );
        const params = computePdfDrawParams(slot, placement, exifOri, userRot);

        const theta = (params.rotateDegPdf * Math.PI) / 180;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);

        // Rotate the 4 corners of (0,0)-(dwPt, dhPt) around (drawXPt, drawYPt)
        const rawCorners: Array<[number, number]> = [
          [0, 0],
          [params.dwPt, 0],
          [params.dwPt, params.dhPt],
          [0, params.dhPt],
        ];
        const rotated = rawCorners.map(([rx, ry]) => [
          params.drawXPt + rx * cos - ry * sin,
          params.drawYPt + rx * sin + ry * cos,
        ]);

        const minX = Math.min(...rotated.map((p) => p[0]));
        const maxX = Math.max(...rotated.map((p) => p[0]));
        const minY = Math.min(...rotated.map((p) => p[1]));
        const maxY = Math.max(...rotated.map((p) => p[1]));

        const expectedHalfW = (placement.visW * MM_TO_PT) / 2;
        const expectedHalfH = (placement.visH * MM_TO_PT) / 2;

        expect(minX).toBeCloseTo(params.cxPt - expectedHalfW, 4);
        expect(maxX).toBeCloseTo(params.cxPt + expectedHalfW, 4);
        expect(minY).toBeCloseTo(params.cyPt - expectedHalfH, 4);
        expect(maxY).toBeCloseTo(params.cyPt + expectedHalfH, 4);
      }
    }
  });
});

describe('generateA4Pdf', () => {
  it('generates a valid 1-page A4 PDF (595.28 × 841.89 pt) from a lossless PNG File', async () => {
    // Minimal valid 1×1 RGBA PNG
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const binary = atob(pngBase64);
    const pngBytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const file = new File([pngBytes], 'teste.png', { type: 'image/png' });

    const options: SheetOptions = {
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 12,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
    };
    const slots = computeSheetSlots(options);
    const slotStates: SlotPhotoState[] = [
      {
        photo: {
          file,
          name: 'teste.png',
          mimeType: 'image/png',
          sizeBytes: pngBytes.byteLength,
          objectUrl: 'blob:mock',
          naturalWidth: 1,
          naturalHeight: 1,
          exifOrientation: 1,
        },
        fitMode: 'cover',
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
        rotation: 0,
        autoRotated: false,
      },
      {
        photo: null,
        fitMode: 'cover',
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
        rotation: 0,
        autoRotated: false,
      },
    ];

    const pdfBytes = await generateA4Pdf(slots, slotStates, options);
    const loaded = await PDFDocument.load(pdfBytes);

    expect(loaded.getPageCount()).toBe(1);
    const page = loaded.getPage(0);
    const { width, height } = page.getSize();
    expect(Math.abs(width - 595.28)).toBeLessThan(0.1);
    expect(Math.abs(height - 841.89)).toBeLessThan(0.1);
  });
});

function buildFtypBox(majorBrand: string, compatibleBrands: string[] = []): ArrayBuffer {
  const boxSize = 16 + compatibleBrands.length * 4;
  const buf = new ArrayBuffer(boxSize);
  const view = new DataView(buf);
  view.setUint32(0, boxSize, false);
  const writeFourCC = (offset: number, code: string) => {
    for (let i = 0; i < 4; i++) {
      view.setUint8(offset + i, code.charCodeAt(i));
    }
  };
  writeFourCC(4, 'ftyp');
  writeFourCC(8, majorBrand);
  view.setUint32(12, 0, false);
  compatibleBrands.forEach((brand, idx) => writeFourCC(16 + idx * 4, brand));
  return buf;
}

describe('HEIC detection', () => {
  it('detects HEIC/HEIF containers from ISO BMFF ftyp major and compatible brands', () => {
    expect(isHeicBuffer(buildFtypBox('heic'))).toBe(true);
    expect(isHeicBuffer(buildFtypBox('mif1', ['msf1', 'heic']))).toBe(true);
    expect(isHeicBuffer(buildFtypBox('isom', ['iso2', 'mp41']))).toBe(false);
    expect(isHeicBuffer(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer)).toBe(false);
  });

  it('detects HEIC files by extension, MIME type, or buffer', () => {
    const emptyBytes = new Uint8Array(0);
    expect(isHeicFile(new File([emptyBytes], 'IMG_1234.HEIC'))).toBe(true);
    expect(isHeicFile(new File([emptyBytes], 'photo', { type: 'image/heif' }))).toBe(true);
    expect(
      isHeicFile(
        new File([emptyBytes], 'photo.dat', { type: 'application/octet-stream' }),
        buildFtypBox('heic'),
      ),
    ).toBe(true);
    expect(isHeicFile(new File([emptyBytes], 'foto.jpg', { type: 'image/jpeg' }))).toBe(false);
  });
});

describe('Free slot positioning and snapping', () => {
  it('applies overrides, clamps out-of-bounds positions, and swaps frame dimensions when rotatedFrame is true', () => {
    const base = computeSheetSlots({
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 12,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
    });

    const moved = applySlotOverrides(base, [
      { xMm: -15, yMm: 500 },
      { xMm: 120, yMm: 10, rotatedFrame: true },
    ]);

    expect(moved[0].xMm).toBe(0);
    expect(moved[0].yMm).toBe(A4_HEIGHT_MM - 100);
    expect(moved[0].widthMm).toBe(150);
    expect(moved[0].heightMm).toBe(100);

    // Slot 1 swapped from 150×100 to 100×150 and clamped within 210 mm width
    expect(moved[1].widthMm).toBe(100);
    expect(moved[1].heightMm).toBe(150);
    expect(moved[1].xMm).toBe(A4_WIDTH_MM - 100);
    expect(moved[1].yMm).toBe(10);
  });

  it('snaps to A4 center, safe margin, and other slot edges unless disableSnap is true', () => {
    const other = { id: 1 as const, label: 'Slot 2', xMm: 20, yMm: 170, widthMm: 150, heightMm: 100 };

    // Near center X (30 mm for 150 mm slot -> guide at 105 mm) and near safe top margin (5 mm)
    const snappedCenter = snapSlotPosition(0, 31.2, 6.1, 150, 100, [other]);
    expect(snappedCenter.xMm).toBe(30);
    expect(snappedCenter.yMm).toBe(5);
    expect(snappedCenter.guides).toContainEqual({ axis: 'x', posMm: 105 });
    expect(snappedCenter.guides).toContainEqual({ axis: 'y', posMm: 5 });

    // Near other slot's left edge (20 mm) and touching its top edge (170 - 100 = 70 mm)
    const snappedOther = snapSlotPosition(0, 21.0, 68.8, 150, 100, [other]);
    expect(snappedOther.xMm).toBe(20);
    expect(snappedOther.yMm).toBe(70);
    expect(snappedOther.guides).toContainEqual({ axis: 'x', posMm: 20 });
    expect(snappedOther.guides).toContainEqual({ axis: 'y', posMm: 170 });

    // Free movement when disableSnap is true
    const free = snapSlotPosition(0, 31.2, 6.1, 150, 100, [other], { disableSnap: true });
    expect(free.xMm).toBeCloseTo(31.2, 6);
    expect(free.yMm).toBeCloseTo(6.1, 6);
    expect(free.guides).toEqual([]);
  });

  it('generates valid A4 PDF with moved slot positions and crop marks enabled', async () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
    const file = new File([pngBytes], 'moved.png', { type: 'image/png' });

    const options: SheetOptions = {
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 12,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
    };
    const base = computeSheetSlots(options);
    const movedSlots = applySlotOverrides(base, [
      { xMm: 10, yMm: 15 },
      { xMm: 95, yMm: 130, rotatedFrame: true },
    ]);
    const slotStates: SlotPhotoState[] = [
      {
        photo: {
          file,
          name: 'moved.png',
          mimeType: 'image/png',
          sizeBytes: pngBytes.byteLength,
          objectUrl: 'blob:mock',
          naturalWidth: 1,
          naturalHeight: 1,
          exifOrientation: 1,
        },
        fitMode: 'cover',
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
        rotation: 0,
        autoRotated: false,
      },
      {
        photo: null,
        fitMode: 'cover',
        zoom: 1,
        panXMm: 0,
        panYMm: 0,
        rotation: 0,
        autoRotated: false,
      },
    ];

    const pdfBytes = await generateA4Pdf(movedSlots, slotStates, options);
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
  });
});

describe('Landscape A4 orientation (R1)', () => {
  const presets: LayoutPresetId[] = [
    '2x-10x15',
    '1x-10x15',
    '1x-15x21',
    '2x-15x21',
    'mixed-15x21-10x15',
    '2x-13x18',
    '4x-9x13',
    '4x-7x10',
    '6x-7x10',
    '4x-9x9',
    '8x-3x4',
    '1x-18x24',
    '1x-20x25',
    '1x-a4',
    'custom-free',
  ];

  it('returns 210x297 in portrait and 297x210 in landscape via getSheetDimensions', () => {
    expect(getSheetDimensions()).toEqual({ widthMm: 210, heightMm: 297 });
    expect(getSheetDimensions('portrait')).toEqual({ widthMm: 210, heightMm: 297 });
    expect(getSheetDimensions('landscape')).toEqual({ widthMm: 297, heightMm: 210 });
  });

  it('keeps every slot strictly within 297 × 210 mm across all 14 presets in landscape', () => {
    for (const preset of presets) {
      for (const safeMarginFor2x15x21 of [true, false]) {
        for (const single10x15Orientation of ['landscape', 'portrait'] as const) {
          for (const customSlotCount of preset === 'custom-free' ? [1, 2, 4, 8, 12] : [5]) {
            const opts: SheetOptions = {
              preset,
              showCropMarks: true,
              gapMm: 12,
              safeMarginFor2x15x21,
              single10x15Orientation,
              customSlotCount,
              sheetOrientation: 'landscape',
            };
            const slots = computeSheetSlots(opts);
            expect(slots.length).toBeGreaterThanOrEqual(1);
            expect(slots.length).toBeLessThanOrEqual(12);
            for (const slot of slots) {
              expect(slot.xMm).toBeGreaterThanOrEqual(0);
              expect(slot.yMm).toBeGreaterThanOrEqual(0);
              expect(slot.xMm + slot.widthMm).toBeLessThanOrEqual(297 + 1e-6);
              expect(slot.yMm + slot.heightMm).toBeLessThanOrEqual(210 + 1e-6);
            }
          }
        }
      }
    }
  });

  it('computes landscape crop marks with vertical seam line on borderless 2x-15x21', () => {
    const slots = computeSheetSlots({
      preset: '2x-15x21',
      showCropMarks: true,
      gapMm: 0,
      safeMarginFor2x15x21: false,
      single10x15Orientation: 'landscape',
      sheetOrientation: 'landscape',
    });
    const segments = computeCropMarkSegments(slots, 'landscape');
    expect(segments).toContainEqual({
      x1Mm: 148.5,
      y1Mm: 0,
      x2Mm: 148.5,
      y2Mm: 210,
      dashed: true,
    });
  });

  it('supports applySlotOverrides, autoPackSlots, snapSlotPosition, and computePdfDrawParams in landscape', () => {
    const base = computeSheetSlots({
      preset: 'custom-free',
      showCropMarks: true,
      gapMm: 8,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      customSlotCount: 3,
      sheetOrientation: 'landscape',
    });

    const overridden = applySlotOverrides(
      base,
      [
        { xMm: 280, yMm: 250, widthMm: 130, heightMm: 90 },
        { xMm: -10, yMm: 10, widthMm: 100, heightMm: 150 },
        { xMm: 20, yMm: 20, widthMm: 70, heightMm: 100 },
      ],
      'landscape',
    );
    expect(overridden[0].xMm).toBe(297 - 130);
    expect(overridden[0].yMm).toBe(210 - 90);
    expect(overridden[1].xMm).toBe(0);

    const packedOverrides = autoPackSlots(overridden, 8, 5, 'landscape');
    const packed = applySlotOverrides(base, packedOverrides, 'landscape');
    for (const s of packed) {
      expect(s.xMm).toBeGreaterThanOrEqual(0);
      expect(s.yMm).toBeGreaterThanOrEqual(0);
      expect(s.xMm + s.widthMm).toBeLessThanOrEqual(297 + 1e-6);
      expect(s.yMm + s.heightMm).toBeLessThanOrEqual(210 + 1e-6);
    }

    const snapped = snapSlotPosition(0, 100, 10, 100, 150, [], { sheetOrientation: 'landscape' });
    // Center X of 297 for width 100 is 98.5 (guide at 148.5)
    expect(snapped.xMm).toBeCloseTo(98.5, 5);
    expect(snapped.guides).toContainEqual({ axis: 'x', posMm: 148.5 });

    const placement = computePlacement(100, 150, 2000, 3000, 'cover', 1, 0, 0, 0);
    const drawParams = computePdfDrawParams(packed[0], placement, 1, 0, 'landscape');
    expect(drawParams.slotYPt).toBeCloseTo((210 - packed[0].yMm - packed[0].heightMm) * MM_TO_PT, 4);
  });

  it('exports a 1-page landscape A4 PDF (841.89 × 595.28 pt)', async () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
    const file = new File([pngBytes], 'landscape.png', { type: 'image/png' });

    const options: SheetOptions = {
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 12,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      sheetOrientation: 'landscape',
    };
    const slots = computeSheetSlots(options);
    const slotStates: SlotPhotoState[] = slots.map((_, idx) => ({
      photo:
        idx === 0
          ? {
              file,
              name: 'landscape.png',
              mimeType: 'image/png',
              sizeBytes: pngBytes.byteLength,
              objectUrl: 'blob:mock',
              naturalWidth: 1,
              naturalHeight: 1,
              exifOrientation: 1,
            }
          : null,
      fitMode: 'cover',
      zoom: 1,
      panXMm: 0,
      panYMm: 0,
      rotation: 0,
      autoRotated: false,
    }));

    const pdfBytes = await generateA4Pdf(slots, slotStates, options);
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
    const { width, height } = loaded.getPage(0).getSize();
    expect(Math.abs(width - 841.89)).toBeLessThan(0.1);
    expect(Math.abs(height - 595.28)).toBeLessThan(0.1);
  });
});

describe('Card text in PDF export (R2)', () => {
  it('generates valid portrait and landscape PDFs across all 3 text modes, with and without photos, and with non-WinAnsi chars', async () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
    const file = new File([pngBytes], 'card.png', { type: 'image/png' });

    const photo = {
      file,
      name: 'card.png',
      mimeType: 'image/png',
      sizeBytes: pngBytes.byteLength,
      objectUrl: 'blob:mock',
      naturalWidth: 1,
      naturalHeight: 1,
      exifOrientation: 1,
    };

    for (const sheetOrientation of ['portrait', 'landscape'] as const) {
      const options: SheetOptions = {
        preset: '4x-9x13',
        showCropMarks: true,
        gapMm: 8,
        safeMarginFor2x15x21: true,
        single10x15Orientation: 'landscape',
        sheetOrientation,
      };
      const slots = computeSheetSlots(options);

      const slotStates: SlotPhotoState[] = [
        {
          photo,
          fitMode: 'cover',
          zoom: 1,
          panXMm: 0,
          panYMm: 0,
          rotation: 0,
          autoRotated: false,
          cardText: {
            ...DEFAULT_CARD_TEXT,
            text: '“Memórias de São João” — Verão ’26 🎉❤️',
            position: 'overlay',
            overlayAlign: 'bottom',
            fontId: 'script',
            color: '#ffffff',
            backdrop: true,
          },
        },
        {
          photo,
          fitMode: 'cover',
          zoom: 1,
          panXMm: 0,
          panYMm: 0,
          rotation: 0,
          autoRotated: false,
          cardText: {
            ...DEFAULT_CARD_TEXT,
            text: 'Acima da foto\nCom acentuação áéíóú çãõ',
            position: 'above',
            fontId: 'serif',
            color: '#1c1917',
            fontSizePt: 16,
          },
        },
        {
          photo: null,
          fitMode: 'cover',
          zoom: 1,
          panXMm: 0,
          panYMm: 0,
          rotation: 0,
          autoRotated: false,
          cardText: {
            ...DEFAULT_CARD_TEXT,
            text: 'Cartão somente texto sem foto 📸✨',
            position: 'below',
            fontId: 'typewriter',
            color: '#9f1239',
            fontSizePt: 20,
          },
        },
        {
          photo: null,
          fitMode: 'cover',
          zoom: 1,
          panXMm: 0,
          panYMm: 0,
          rotation: 0,
          autoRotated: false,
          cardText: {
            ...DEFAULT_CARD_TEXT,
            text: '   ',
            position: 'below',
          },
        },
      ];

      const pdfBytes = await generateA4Pdf(slots, slotStates, options);
      const loaded = await PDFDocument.load(pdfBytes);
      expect(loaded.getPageCount()).toBe(1);
      const { width, height } = loaded.getPage(0).getSize();
      if (sheetOrientation === 'portrait') {
        expect(Math.abs(width - 595.28)).toBeLessThan(0.1);
        expect(Math.abs(height - 841.89)).toBeLessThan(0.1);
      } else {
        expect(Math.abs(width - 841.89)).toBeLessThan(0.1);
        expect(Math.abs(height - 595.28)).toBeLessThan(0.1);
      }
    }
  });
});
