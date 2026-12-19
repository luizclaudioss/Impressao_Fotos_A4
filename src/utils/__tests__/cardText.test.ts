import { describe, expect, it } from 'vitest';
import type { CardFontId, CardTextConfig, SlotRect } from '../../types';
import {
  CARD_FONTS,
  CARD_TEXT_COLORS,
  DEFAULT_CARD_TEXT,
  computeCardRegions,
  fitCardTextLines,
  getCardFontSpec,
  getPdfStandardFontForCard,
  hasCardText,
  isLightColor,
  layoutCardText,
  measureTextInMm,
  renderCardTextToPng,
  sanitizeWinAnsiText,
} from '../cardText';
import { MIN_SLOT_SIZE_MM } from '../layoutMath';

function makeSlot(widthMm: number, heightMm: number, xMm = 10, yMm = 15): SlotRect {
  return {
    id: 0,
    label: 'Teste',
    xMm,
    yMm,
    widthMm,
    heightMm,
  };
}

function makeConfig(overrides: Partial<CardTextConfig> = {}): CardTextConfig {
  return {
    ...DEFAULT_CARD_TEXT,
    text: 'Com amor, Família Silva',
    ...overrides,
  };
}

describe('cardText catalog & helpers', () => {
  it('exposes 5 stylized fonts, neutral/print color presets, and PDF standard font mappings', () => {
    expect(CARD_FONTS).toHaveLength(5);
    expect(CARD_TEXT_COLORS.length).toBeGreaterThanOrEqual(7);

    const fontIds: CardFontId[] = ['script', 'handwriting', 'serif', 'modern', 'typewriter'];
    for (const id of fontIds) {
      const spec = getCardFontSpec(id);
      expect(spec.id).toBe(id);
      expect(spec.cssFamily.length).toBeGreaterThan(0);
    }

    expect(getPdfStandardFontForCard('script')).toBe('TimesRomanItalic');
    expect(getPdfStandardFontForCard('handwriting')).toBe('TimesRomanItalic');
    expect(getPdfStandardFontForCard('serif')).toBe('TimesRoman');
    expect(getPdfStandardFontForCard('modern')).toBe('Helvetica');
    expect(getPdfStandardFontForCard('typewriter')).toBe('Courier');
  });

  it('detects empty and whitespace-only card text accurately', () => {
    expect(hasCardText(null)).toBe(false);
    expect(hasCardText(undefined)).toBe(false);
    expect(hasCardText(makeConfig({ text: '' }))).toBe(false);
    expect(hasCardText(makeConfig({ text: '   \n\t  ' }))).toBe(false);
    expect(hasCardText(makeConfig({ text: 'Verão 2026' }))).toBe(true);
  });

  it('classifies light vs dark colors for scrim polarity', () => {
    expect(isLightColor('#ffffff')).toBe(true);
    expect(isLightColor('#fef3c7')).toBe(true);
    expect(isLightColor('#e5e5e5')).toBe(true);
    expect(isLightColor('#1c1917')).toBe(false);
    expect(isLightColor('#404040')).toBe(false);
    expect(isLightColor('#9f1239')).toBe(false);
    expect(isLightColor('#166534')).toBe(false);
    expect(isLightColor('#b45309')).toBe(false);
  });

  it('sanitizes emojis, smart quotes, and em-dashes while preserving Portuguese diacritics', () => {
    const raw = '“Olá, São João!” — Verão ’26… à côr & çãõ ÁÉÍÓÚ ❤️📸🎉';
    const sanitized = sanitizeWinAnsiText(raw);
    expect(sanitized).toContain('"Olá, São João!"');
    expect(sanitized).toContain(" - Verão '26...");
    expect(sanitized).toContain('à côr & çãõ ÁÉÍÓÚ');
    expect(sanitized).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect(sanitized).not.toContain('—');
    expect(sanitized).not.toContain('“');
    expect(sanitized).not.toContain('”');
  });
});

describe('computeCardRegions', () => {
  it('returns full slot without shrinking when text is empty or whitespace-only', () => {
    const slot = makeSlot(100, 150);
    const regions = computeCardRegions(slot, makeConfig({ text: '   \n  ', position: 'below' }));
    expect(regions.hasText).toBe(false);
    expect(regions.bandHeightMm).toBe(0);
    expect(regions.photoRect).toEqual(slot);
    expect(regions.textRect).toEqual(slot);
  });

  it('keeps full photo and positions innerTextRect for overlay top/center/bottom', () => {
    const slot = makeSlot(150, 100, 20, 30);
    const top = computeCardRegions(slot, makeConfig({ position: 'overlay', overlayAlign: 'top' }));
    const center = computeCardRegions(slot, makeConfig({ position: 'overlay', overlayAlign: 'center' }));
    const bottom = computeCardRegions(slot, makeConfig({ position: 'overlay', overlayAlign: 'bottom' }));

    for (const r of [top, center, bottom]) {
      expect(r.hasText).toBe(true);
      expect(r.photoRect).toEqual(slot);
      expect(r.textRect).toEqual(slot);
      expect(r.innerTextRect.xMm).toBeGreaterThanOrEqual(slot.xMm);
      expect(r.innerTextRect.yMm).toBeGreaterThanOrEqual(slot.yMm);
      expect(r.innerTextRect.xMm + r.innerTextRect.widthMm).toBeLessThanOrEqual(slot.xMm + slot.widthMm + 1e-6);
      expect(r.innerTextRect.yMm + r.innerTextRect.heightMm).toBeLessThanOrEqual(slot.yMm + slot.heightMm + 1e-6);
    }

    expect(top.innerTextRect.yMm).toBeLessThan(center.innerTextRect.yMm);
    expect(center.innerTextRect.yMm).toBeLessThan(bottom.innerTextRect.yMm);
  });

  it('partitions slot cleanly without overlap in above and below modes across minimum and standard sizes', () => {
    const testSlots = [
      makeSlot(MIN_SLOT_SIZE_MM, MIN_SLOT_SIZE_MM, 0, 0),
      makeSlot(30, 40, 15, 25),
      makeSlot(100, 150, 5, 10),
    ];

    for (const slot of testSlots) {
      for (const position of ['above', 'below'] as const) {
        for (const fontSizePt of [10, 18, 42]) {
          const r = computeCardRegions(slot, makeConfig({ position, fontSizePt, text: 'Linha 1\nLinha 2' }));
          expect(r.hasText).toBe(true);
          expect(r.photoRect.heightMm + r.textRect.heightMm).toBeCloseTo(slot.heightMm, 6);
          expect(r.photoRect.heightMm).toBeGreaterThanOrEqual(slot.heightMm * 0.6 - 1e-6);
          expect(r.innerTextRect.heightMm).toBeGreaterThanOrEqual(3.3);

          // Non-overlapping vertical bands
          if (position === 'above') {
            expect(r.textRect.yMm).toBeCloseTo(slot.yMm, 6);
            expect(r.photoRect.yMm).toBeCloseTo(r.textRect.yMm + r.textRect.heightMm, 6);
          } else {
            expect(r.photoRect.yMm).toBeCloseTo(slot.yMm, 6);
            expect(r.textRect.yMm).toBeCloseTo(r.photoRect.yMm + r.photoRect.heightMm, 6);
          }

          // Strict containment within slot
          for (const rect of [r.photoRect, r.textRect, r.innerTextRect]) {
            expect(rect.xMm).toBeGreaterThanOrEqual(slot.xMm - 1e-6);
            expect(rect.yMm).toBeGreaterThanOrEqual(slot.yMm - 1e-6);
            expect(rect.xMm + rect.widthMm).toBeLessThanOrEqual(slot.xMm + slot.widthMm + 1e-6);
            expect(rect.yMm + rect.heightMm).toBeLessThanOrEqual(slot.yMm + slot.heightMm + 1e-6);
          }
        }
      }
    }
  });
});

describe('fitCardTextLines & layoutCardText', () => {
  it('applies 1.06 cursive overhang safety factor in measureTextInMm', () => {
    const scriptW = measureTextInMm('Memórias', "'Great Vibes', cursive", 5, 'script');
    const handW = measureTextInMm('Memórias', "'Dancing Script', cursive", 5, 'handwriting');
    const serifW = measureTextInMm('Memórias', "'Playfair Display', serif", 5, 'serif');
    expect(scriptW).toBeCloseTo(serifW * 1.06, 6);
    expect(handW).toBeCloseTo(serifW * 1.06, 6);
  });

  it('wraps multi-word text, hard-breaks long tokens, and strictly respects bounds even on 20x20 mm slots', () => {
    const minSlot = makeSlot(MIN_SLOT_SIZE_MM, MIN_SLOT_SIZE_MM);
    const extremeTexts = [
      'Uma lembrança inesquecível de férias em família no litoral brasileiro com todos reunidos para sempre!',
      'SUPERPALAVRALONGAQUENAOTEMESPACOSPARAPODERQUEBRARLINHASAUTOMATICAMENTE',
      'Linha 1\nLinha 2\nLinha 3\nLinha 4\nLinha 5',
    ];

    for (const position of ['overlay', 'above', 'below'] as const) {
      for (const fontId of ['script', 'handwriting', 'serif', 'modern', 'typewriter'] as const) {
        for (const text of extremeTexts) {
          const cfg = makeConfig({ text, position, fontId, fontSizePt: 42 });
          const regions = computeCardRegions(minSlot, cfg);
          const fitted = layoutCardText(regions.innerTextRect, cfg);

          expect(fitted.lines.length).toBeGreaterThanOrEqual(1);
          expect(fitted.totalHeightMm).toBeLessThanOrEqual(regions.innerTextRect.heightMm + 1e-6);

          const spec = getCardFontSpec(fontId);
          for (const line of fitted.lines) {
            const w = measureTextInMm(line, spec.cssFamily, fitted.fontSizeMm, fontId);
            expect(w).toBeLessThanOrEqual(regions.innerTextRect.widthMm + 1e-6);
          }
        }
      }
    }
  });

  it('appends ellipsis when text still exceeds maxHeightMm at minimum font size', () => {
    const measure = (s: string, sizeMm: number) => s.length * sizeMm * 0.6;
    const longText = Array.from({ length: 20 }, (_, i) => `Palavra${i}`).join(' ');
    const fitted = fitCardTextLines(longText, 16, 4.0, 6, measure, 1.24);
    expect(fitted.totalHeightMm).toBeLessThanOrEqual(4.0 + 1e-6);
    expect(fitted.lines[fitted.lines.length - 1].endsWith('…')).toBe(true);
    for (const line of fitted.lines) {
      expect(measure(line, fitted.fontSizeMm)).toBeLessThanOrEqual(16 + 1e-6);
    }
  });

  it('returns null from renderCardTextToPng in non-DOM Node environment', async () => {
    const slot = makeSlot(100, 150);
    const cfg = makeConfig({ text: 'Teste' });
    const regions = computeCardRegions(slot, cfg);
    const res = await renderCardTextToPng(regions.textRect, regions.innerTextRect, cfg);
    expect(res).toBeNull();
  });
});
