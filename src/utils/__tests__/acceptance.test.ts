import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type {
  CardFontId,
  CardOverlayAlign,
  CardTextConfig,
  CardTextPosition,
  LayoutPresetId,
  LoadedPhoto,
  SheetOptions,
  SheetOrientation,
  SlotPhotoState,
  SlotRect,
} from '../../types';
import {
  CARD_FONTS,
  CARD_TEXT_COLORS,
  DEFAULT_CARD_TEXT,
  computeCardRegions,
  getCardFontSpec,
  getPdfStandardFontForCard,
  hasCardText,
  isLightColor,
  layoutCardText,
  measureTextInMm,
  sanitizeWinAnsiText,
} from '../cardText';
import {
  MM_TO_PT,
  applySlotOverrides,
  autoPackSlots,
  computeCropMarkSegments,
  computePlacement,
  computeSheetSlots,
  getSheetDimensions,
} from '../layoutMath';
import { generateA4Pdf } from '../pdfGenerator';

const TEST_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createTestPhoto(name = 'foto-teste.png'): LoadedPhoto {
  const bytes = Uint8Array.from(atob(TEST_PNG_BASE64), (c) => c.charCodeAt(0));
  const file = new File([bytes], name, { type: 'image/png' });
  return {
    file,
    name,
    mimeType: 'image/png',
    sizeBytes: bytes.byteLength,
    objectUrl: `blob:test/${name}`,
    naturalWidth: 1,
    naturalHeight: 1,
    exifOrientation: 1,
  };
}

function createSlotState(
  photo: LoadedPhoto | null,
  cardText?: CardTextConfig,
): SlotPhotoState {
  return {
    photo,
    fitMode: 'cover',
    zoom: 1,
    panXMm: 0,
    panYMm: 0,
    rotation: 0,
    autoRotated: false,
    cardText,
  };
}

function assertRectInsideBounds(
  inner: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  outer: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  eps = 1e-6,
): void {
  expect(inner.widthMm).toBeGreaterThan(0);
  expect(inner.heightMm).toBeGreaterThan(0);
  expect(inner.xMm).toBeGreaterThanOrEqual(outer.xMm - eps);
  expect(inner.yMm).toBeGreaterThanOrEqual(outer.yMm - eps);
  expect(inner.xMm + inner.widthMm).toBeLessThanOrEqual(outer.xMm + outer.widthMm + eps);
  expect(inner.yMm + inner.heightMm).toBeLessThanOrEqual(outer.yMm + outer.heightMm + eps);
}

function assertNoRectOverlap(a: SlotRect, b: SlotRect, eps = 1e-6): void {
  const separatedX = a.xMm + a.widthMm <= b.xMm + eps || b.xMm + b.widthMm <= a.xMm + eps;
  const separatedY = a.yMm + a.heightMm <= b.yMm + eps || b.yMm + b.heightMm <= a.yMm + eps;
  expect(separatedX || separatedY).toBe(true);
}

describe('Acceptance — R1: Landscape A4 End-to-End', () => {
  const targetPresets: LayoutPresetId[] = [
    '1x-10x15',
    '2x-10x15',
    '1x-15x21',
    '2x-15x21',
    '4x-9x13',
    '1x-a4',
    'custom-free',
  ];

  it.each<[SheetOrientation, number, number]>([
    ['portrait', 210, 297],
    ['landscape', 297, 210],
  ])(
    'computes valid non-overlapping slots and crop marks in %s orientation (%dx%d mm) across key presets',
    (sheetOrientation, expectedW, expectedH) => {
      const dims = getSheetDimensions(sheetOrientation);
      expect(dims).toEqual({ widthMm: expectedW, heightMm: expectedH });
      const sheetBounds = { xMm: 0, yMm: 0, widthMm: expectedW, heightMm: expectedH };

      for (const preset of targetPresets) {
        for (const safeMarginFor2x15x21 of [true, false]) {
          const slots = computeSheetSlots({
            preset,
            showCropMarks: true,
            gapMm: 10,
            safeMarginFor2x15x21,
            single10x15Orientation: 'landscape',
            customSlotCount: 6,
            sheetOrientation,
          });

          expect(slots.length).toBeGreaterThanOrEqual(1);
          for (let i = 0; i < slots.length; i++) {
            assertRectInsideBounds(slots[i], sheetBounds);
            for (let j = i + 1; j < slots.length; j++) {
              assertNoRectOverlap(slots[i], slots[j]);
            }
          }

          const segments = computeCropMarkSegments(slots, sheetOrientation);
          for (const seg of segments) {
            expect(Math.min(seg.x1Mm, seg.x2Mm)).toBeGreaterThanOrEqual(-1e-6);
            expect(Math.max(seg.x1Mm, seg.x2Mm)).toBeLessThanOrEqual(expectedW + 1e-6);
            expect(Math.min(seg.y1Mm, seg.y2Mm)).toBeGreaterThanOrEqual(-1e-6);
            expect(Math.max(seg.y1Mm, seg.y2Mm)).toBeLessThanOrEqual(expectedH + 1e-6);

            const midX = (seg.x1Mm + seg.x2Mm) / 2;
            const midY = (seg.y1Mm + seg.y2Mm) / 2;
            for (const s of slots) {
              const insideSlot =
                midX > s.xMm + 0.2 &&
                midX < s.xMm + s.widthMm - 0.2 &&
                midY > s.yMm + 0.2 &&
                midY < s.yMm + s.heightMm - 0.2;
              expect(insideSlot).toBe(false);
            }
          }
        }
      }
    },
  );

  it('switches layout geometry and dashed seam direction cleanly when toggling portrait <-> landscape', () => {
    const baseOpts: Omit<SheetOptions, 'sheetOrientation'> = {
      preset: '2x-10x15',
      showCropMarks: true,
      gapMm: 10,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
    };

    const portrait2x10x15 = computeSheetSlots({ ...baseOpts, sheetOrientation: 'portrait' });
    const landscape2x10x15 = computeSheetSlots({ ...baseOpts, sheetOrientation: 'landscape' });
    // Portrait stacks vertically; landscape places side-by-side horizontally
    expect(portrait2x10x15[0].xMm).toBeCloseTo(portrait2x10x15[1].xMm, 6);
    expect(portrait2x10x15[1].yMm).toBeGreaterThan(portrait2x10x15[0].yMm);
    expect(landscape2x10x15[0].yMm).toBeCloseTo(landscape2x10x15[1].yMm, 6);
    expect(landscape2x10x15[1].xMm).toBeGreaterThan(landscape2x10x15[0].xMm);

    const portraitA4 = computeSheetSlots({
      ...baseOpts,
      preset: '1x-a4',
      safeMarginFor2x15x21: false,
      sheetOrientation: 'portrait',
    });
    const landscapeA4 = computeSheetSlots({
      ...baseOpts,
      preset: '1x-a4',
      safeMarginFor2x15x21: false,
      sheetOrientation: 'landscape',
    });
    expect(portraitA4[0]).toMatchObject({ xMm: 0, yMm: 0, widthMm: 210, heightMm: 297 });
    expect(landscapeA4[0]).toMatchObject({ xMm: 0, yMm: 0, widthMm: 297, heightMm: 210 });

    const borderless2x15x21Portrait = computeSheetSlots({
      ...baseOpts,
      preset: '2x-15x21',
      safeMarginFor2x15x21: false,
      sheetOrientation: 'portrait',
    });
    const borderless2x15x21Landscape = computeSheetSlots({
      ...baseOpts,
      preset: '2x-15x21',
      safeMarginFor2x15x21: false,
      sheetOrientation: 'landscape',
    });
    expect(computeCropMarkSegments(borderless2x15x21Portrait, 'portrait')).toContainEqual({
      x1Mm: 0,
      y1Mm: 148.5,
      x2Mm: 210,
      y2Mm: 148.5,
      dashed: true,
    });
    expect(computeCropMarkSegments(borderless2x15x21Landscape, 'landscape')).toContainEqual({
      x1Mm: 148.5,
      y1Mm: 0,
      x2Mm: 148.5,
      y2Mm: 210,
      dashed: true,
    });
  });

  it('auto-packs mixed-size custom slots within sheet bounds in both portrait and landscape', () => {
    const base = computeSheetSlots({
      preset: 'custom-free',
      showCropMarks: true,
      gapMm: 8,
      safeMarginFor2x15x21: true,
      single10x15Orientation: 'landscape',
      customSlotCount: 4,
      sheetOrientation: 'portrait',
    });

    const mixedSizes = [
      { xMm: 0, yMm: 0, widthMm: 90, heightMm: 90 },
      { xMm: 0, yMm: 0, widthMm: 90, heightMm: 90 },
      { xMm: 0, yMm: 0, widthMm: 90, heightMm: 90 },
      { xMm: 0, yMm: 0, widthMm: 70, heightMm: 90 },
    ];

    for (const sheetOrientation of ['portrait', 'landscape'] as const) {
      const { widthMm, heightMm } = getSheetDimensions(sheetOrientation);
      const sized = applySlotOverrides(base, mixedSizes, sheetOrientation);
      const packedOverrides = autoPackSlots(sized, 8, 5, sheetOrientation);
      const packed = applySlotOverrides(base, packedOverrides, sheetOrientation);

      for (let i = 0; i < packed.length; i++) {
        assertRectInsideBounds(packed[i], { xMm: 0, yMm: 0, widthMm, heightMm });
        for (let j = i + 1; j < packed.length; j++) {
          assertNoRectOverlap(packed[i], packed[j]);
        }
      }

      if (sheetOrientation === 'portrait') {
        // Portrait usableW = 200mm: only two 90mm slots fit on row 1 (90+8+90=188 <= 200)
        expect(packed[2].yMm).toBeGreaterThan(packed[0].yMm);
      } else {
        // Landscape usableW = 287mm: three 90mm slots fit on row 1 (90*3 + 16 = 286 <= 287)
        expect(packed[2].yMm).toBeCloseTo(packed[0].yMm, 6);
        expect(packed[3].yMm).toBeGreaterThan(packed[0].yMm);
      }
    }
  });

  it('exports valid A4 PDFs with exact portrait (595.28×841.89 pt) and landscape (841.89×595.28 pt) page dimensions', async () => {
    const photo = createTestPhoto('paisagem.png');

    for (const preset of ['1x-10x15', '2x-10x15', '1x-15x21', '4x-9x13', '1x-a4'] as const) {
      for (const sheetOrientation of ['portrait', 'landscape'] as const) {
        const options: SheetOptions = {
          preset,
          showCropMarks: true,
          gapMm: 8,
          safeMarginFor2x15x21: true,
          single10x15Orientation: 'landscape',
          sheetOrientation,
        };
        const slots = computeSheetSlots(options);
        const slotStates = slots.map((_, idx) => createSlotState(idx === 0 ? photo : null));

        const pdfBytes = await generateA4Pdf(slots, slotStates, options);
        const loaded = await PDFDocument.load(pdfBytes);

        expect(loaded.getPageCount()).toBe(1);
        const { width, height } = loaded.getPage(0).getSize();
        const expectedW = sheetOrientation === 'portrait' ? 595.28 : 841.89;
        const expectedH = sheetOrientation === 'portrait' ? 841.89 : 595.28;
        expect(Math.abs(width - expectedW)).toBeLessThan(0.1);
        expect(Math.abs(height - expectedH)).toBeLessThan(0.1);
      }
    }
  });
});

describe('Acceptance — R2: Card-Style Writing End-to-End', () => {
  const placements: CardTextPosition[] = ['overlay', 'above', 'below'];
  const fontIds: CardFontId[] = ['script', 'handwriting', 'serif', 'modern', 'typewriter'];
  const fontSizesPt = [10, 18, 28, 42];

  it('supports all 5 stylized fonts and evaluates light/dark color polarity accurately', () => {
    expect(CARD_FONTS.map((f) => f.id)).toEqual(fontIds);
    for (const id of fontIds) {
      const spec = getCardFontSpec(id);
      expect(spec.id).toBe(id);
      expect(spec.cssFamily.length).toBeGreaterThan(0);
      expect(getPdfStandardFontForCard(id)).toBeTruthy();
    }

    // Light colors (for dark scrim) vs dark colors (for light scrim)
    expect(isLightColor('#ffffff')).toBe(true);
    expect(isLightColor('#fff')).toBe(true);
    expect(isLightColor('#fef3c7')).toBe(true);
    expect(isLightColor('#fde047')).toBe(true);

    expect(isLightColor('#1c1917')).toBe(false);
    expect(isLightColor('#000000')).toBe(false);
    expect(isLightColor('#111')).toBe(false);
    expect(isLightColor('#334155')).toBe(false);
    expect(isLightColor('#9f1239')).toBe(false);
    expect(isLightColor('#166534')).toBe(false);

    for (const presetColor of CARD_TEXT_COLORS) {
      expect(typeof isLightColor(presetColor.hex)).toBe('boolean');
    }
  });

  it('keeps photoRect, textRect, and innerTextRect strictly within slot bounds without overlap or text overflow', () => {
    const slotsToTest: SlotRect[] = [
      { id: 0, label: 'Mini 3×4', xMm: 10, yMm: 10, widthMm: 30, heightMm: 40 },
      { id: 1, label: 'Padrão 10×15', xMm: 20, yMm: 25, widthMm: 100, heightMm: 150 },
      { id: 2, label: 'Paisagem 15×10', xMm: 40, yMm: 30, widthMm: 150, heightMm: 100 },
    ];

    const sampleTexts = [
      'Feliz Aniversário!',
      'Memórias de São João\nVerão 2026 ❤️🎉\nCom carinho, Família Silva',
      'Um texto bem longo em português com acentuação (áéíóú, âêô, ãõ, ç) para testar quebra de linha automática e redução proporcional dentro da moldura sem transbordamento.',
    ];

    // Whitespace-only text does not activate card band or shrink photo
    for (const slot of slotsToTest) {
      for (const position of placements) {
        const emptyCfg: CardTextConfig = { ...DEFAULT_CARD_TEXT, text: '   \n\t ', position };
        expect(hasCardText(emptyCfg)).toBe(false);
        const emptyRegions = computeCardRegions(slot, emptyCfg);
        expect(emptyRegions.hasText).toBe(false);
        expect(emptyRegions.photoRect).toEqual(slot);
        expect(emptyRegions.bandHeightMm).toBe(0);
      }
    }

    for (const slot of slotsToTest) {
      for (const position of placements) {
        for (const fontId of fontIds) {
          for (const fontSizePt of fontSizesPt) {
            for (const text of sampleTexts) {
              const cfg: CardTextConfig = {
                ...DEFAULT_CARD_TEXT,
                text,
                position,
                overlayAlign: 'bottom',
                fontId,
                fontSizePt,
                color: '#1c1917',
                backdrop: true,
              };
              const regions = computeCardRegions(slot, cfg);
              expect(regions.hasText).toBe(true);

              assertRectInsideBounds(regions.photoRect, slot);
              assertRectInsideBounds(regions.textRect, slot);
              assertRectInsideBounds(regions.innerTextRect, regions.textRect);
              assertRectInsideBounds(regions.innerTextRect, slot);

              if (position === 'overlay') {
                expect(regions.photoRect).toEqual(slot);
                expect(regions.textRect).toEqual(slot);
              } else {
                assertNoRectOverlap(regions.photoRect, regions.textRect);
                expect(regions.photoRect.heightMm + regions.textRect.heightMm).toBeCloseTo(
                  slot.heightMm,
                  6,
                );
                expect(regions.photoRect.heightMm).toBeGreaterThanOrEqual(slot.heightMm * 0.6 - 1e-6);
              }

              // Photo placement stays consistent with partitioned photoRect
              const placement = computePlacement(
                regions.photoRect.widthMm,
                regions.photoRect.heightMm,
                3000,
                2000,
                'cover',
                1,
                0,
                0,
                0,
              );
              expect(placement.visW).toBeGreaterThanOrEqual(regions.photoRect.widthMm - 1e-6);
              expect(placement.visH).toBeGreaterThanOrEqual(regions.photoRect.heightMm - 1e-6);

              // Fitted lines strictly fit innerTextRect
              const fitted = layoutCardText(regions.innerTextRect, cfg);
              expect(fitted.lines.length).toBeGreaterThanOrEqual(1);
              expect(fitted.totalHeightMm).toBeLessThanOrEqual(
                regions.innerTextRect.heightMm + 1e-6,
              );
              const spec = getCardFontSpec(fontId);
              for (const line of fitted.lines) {
                const wMm = measureTextInMm(line, spec.cssFamily, fitted.fontSizeMm, fontId);
                expect(wMm).toBeLessThanOrEqual(regions.innerTextRect.widthMm + 1e-6);
              }
            }
          }
        }
      }
    }
  });

  it('preserves Portuguese diacritics and strips unsupported emojis cleanly in PDF WinAnsi fallback', () => {
    const input = '“Lembranças de São Luís” — Ação & Coração 🇧🇷✨';
    const sanitized = sanitizeWinAnsiText(input);
    expect(sanitized).toBe('"Lembranças de São Luís" - Ação & Coração ');
  });

  it('generates valid multi-object portrait and landscape A4 PDFs across all modes, fonts, sizes, colors, with and without photos', async () => {
    const photo = createTestPhoto('cartao.png');
    const alignCycle: CardOverlayAlign[] = ['top', 'center', 'bottom'];

    const cardConfigs: Array<{ withPhoto: boolean; cardText: CardTextConfig }> = [
      {
        withPhoto: true,
        cardText: {
          text: '“Com amor, São Paulo” — Verão ’26 🎉❤️',
          position: 'overlay',
          overlayAlign: alignCycle[0],
          fontId: 'script',
          color: '#ffffff',
          fontSizePt: 26,
          backdrop: true,
        },
      },
      {
        withPhoto: true,
        cardText: {
          text: 'Para sempre em nossas memórias\nÁgua, Sol & Sorrisos',
          position: 'above',
          overlayAlign: alignCycle[1],
          fontId: 'handwriting',
          color: '#9f1239',
          fontSizePt: 18,
          backdrop: false,
        },
      },
      {
        withPhoto: true,
        cardText: {
          text: 'Editorial Clássica — Edição Limitada com texto extenso para quebra automática dentro da moldura inferior',
          position: 'below',
          overlayAlign: alignCycle[2],
          fontId: 'serif',
          color: '#1c1917',
          fontSizePt: 42,
          backdrop: true,
        },
      },
      {
        withPhoto: false,
        cardText: {
          text: 'Cartão somente texto\nMODO MODERNO 2026 📸',
          position: 'below',
          overlayAlign: 'center',
          fontId: 'modern',
          color: '#166534',
          fontSizePt: 22,
          backdrop: true,
        },
      },
      {
        withPhoto: false,
        cardText: {
          text: 'Retrô Polaroid\n19/12/2026 — Café & Poesia',
          position: 'above',
          overlayAlign: 'top',
          fontId: 'typewriter',
          color: '#334155',
          fontSizePt: 10,
          backdrop: false,
        },
      },
      {
        withPhoto: true,
        cardText: {
          text: 'Sobreposição escura com texto creme claro ✨',
          position: 'overlay',
          overlayAlign: 'center',
          fontId: 'script',
          color: '#fef3c7',
          fontSizePt: 20,
          backdrop: true,
        },
      },
    ];

    for (const sheetOrientation of ['portrait', 'landscape'] as const) {
      const options: SheetOptions = {
        preset: 'custom-free',
        showCropMarks: true,
        gapMm: 8,
        safeMarginFor2x15x21: true,
        single10x15Orientation: 'landscape',
        customSlotCount: cardConfigs.length,
        sheetOrientation,
      };
      const slots = computeSheetSlots(options);
      expect(slots).toHaveLength(cardConfigs.length);

      const slotStates = cardConfigs.map((item) =>
        createSlotState(item.withPhoto ? photo : null, item.cardText),
      );

      const pdfBytes = await generateA4Pdf(slots, slotStates, options);
      expect(pdfBytes.byteLength).toBeGreaterThan(1500);

      const loaded = await PDFDocument.load(pdfBytes);
      expect(loaded.getPageCount()).toBe(1);
      // Multiple indirect objects: catalog, pages, page, contents, fonts, embedded images
      expect(loaded.context.enumerateIndirectObjects().length).toBeGreaterThan(8);

      const { width, height } = loaded.getPage(0).getSize();
      const expectedW = sheetOrientation === 'portrait' ? 595.28 : 841.89;
      const expectedH = sheetOrientation === 'portrait' ? 841.89 : 595.28;
      expect(Math.abs(width - expectedW)).toBeLessThan(0.1);
      expect(Math.abs(height - expectedH)).toBeLessThan(0.1);
      expect(width / MM_TO_PT).toBeCloseTo(sheetOrientation === 'portrait' ? 210 : 297, 1);
      expect(height / MM_TO_PT).toBeCloseTo(sheetOrientation === 'portrait' ? 297 : 210, 1);
    }
  });
});

describe('Acceptance — R3: Dependency Restriction', () => {
  it('adds no new third-party runtime UI, PDF, CSS, or canvas libraries in package.json', async () => {
    const fsModuleName = 'node:fs/promises';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFile: (path: URL, encoding: 'utf8') => Promise<string>;
    };
    const raw = await fs.readFile(new URL('../../../package.json', import.meta.url), 'utf8');
    const pkg = JSON.parse(raw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    const depKeys = Object.keys(pkg.dependencies ?? {}).sort();
    expect(depKeys).toEqual(['heic-to', 'lucide-react', 'pdf-lib', 'react', 'react-dom']);

    const devDepKeys = Object.keys(pkg.devDependencies ?? {}).sort();
    expect(devDepKeys).toEqual([
      '@types/react',
      '@types/react-dom',
      '@vitejs/plugin-react',
      'typescript',
      'vite',
      'vitest',
    ]);
  });
});
