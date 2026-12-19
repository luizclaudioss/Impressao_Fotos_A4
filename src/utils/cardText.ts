import type {
  CardFontId,
  CardFontOption,
  CardRegions,
  CardTextConfig,
  FittedCardText,
  SlotRect,
} from '../types';

export const CARD_FONTS: CardFontOption[] = [
  {
    id: 'script',
    label: 'Caligrafia',
    sample: 'Com amor',
    cssFamily: "'Great Vibes', 'Brush Script MT', 'Segoe Script', 'Apple Chancery', cursive",
  },
  {
    id: 'handwriting',
    label: 'Cursiva Suave',
    sample: 'Para sempre',
    cssFamily: "'Dancing Script', 'Bradley Hand', 'Comic Sans MS', cursive",
  },
  {
    id: 'serif',
    label: 'Editorial Clássica',
    sample: 'Memórias',
    cssFamily: "'Playfair Display', Georgia, 'Palatino Linotype', serif",
  },
  {
    id: 'modern',
    label: 'Moderna Limpa',
    sample: 'MOMENTOS',
    cssFamily: "'Montserrat', Inter, 'Helvetica Neue', sans-serif",
  },
  {
    id: 'typewriter',
    label: 'Retrô Polaroid',
    sample: 'Verão 2026',
    cssFamily: "'Courier Prime', 'Courier New', monospace",
  },
];

export const CARD_TEXT_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'charcoal', label: 'Carvão', hex: '#1c1917' },
  { id: 'slate', label: 'Grafite', hex: '#404040' },
  { id: 'white', label: 'Branco', hex: '#ffffff' },
  { id: 'cream', label: 'Creme', hex: '#fef3c7' },
  { id: 'terracotta', label: 'Terracota', hex: '#b45309' },
  { id: 'wine', label: 'Vinho', hex: '#9f1239' },
  { id: 'forest', label: 'Verde Musgo', hex: '#166534' },
];

export const DEFAULT_CARD_TEXT: CardTextConfig = {
  text: '',
  position: 'below',
  overlayAlign: 'bottom',
  fontId: 'script',
  color: '#1c1917',
  fontSizePt: 18,
  backdrop: true,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function hasCardText(cardText?: CardTextConfig | null): boolean {
  return Boolean(cardText && cardText.text.trim().length > 0);
}

export function getCardFontSpec(fontId: CardFontId): CardFontOption {
  return CARD_FONTS.find((f) => f.id === fontId) ?? CARD_FONTS[0];
}

export function getPdfStandardFontForCard(
  fontId: CardFontId,
): 'TimesRomanItalic' | 'TimesRoman' | 'Helvetica' | 'Courier' {
  switch (fontId) {
    case 'script':
    case 'handwriting':
      return 'TimesRomanItalic';
    case 'serif':
      return 'TimesRoman';
    case 'modern':
      return 'Helvetica';
    case 'typewriter':
      return 'Courier';
  }
}

export function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  return { r: 28, g: 25, b: 23 };
}

export function isLightColor(hex: string): boolean {
  const { r, g, b } = parseHexRgb(hex);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance >= 145;
}

export function sanitizeWinAnsiText(text: string): string {
  const normalized = text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');

  let out = '';
  for (const ch of normalized) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (cp === 0x0a || (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) {
      out += ch;
    }
  }
  return out;
}

export function computeCardRegions(
  slot: SlotRect,
  cardText?: CardTextConfig | null,
): CardRegions {
  if (!hasCardText(cardText) || !cardText) {
    return {
      hasText: false,
      position: cardText?.position ?? 'below',
      photoRect: { ...slot },
      textRect: { ...slot },
      innerTextRect: { ...slot },
      bandHeightMm: 0,
    };
  }

  if (cardText.position === 'overlay') {
    const photoRect: SlotRect = { ...slot };
    const textRect: SlotRect = { ...slot };
    const padX = Math.min(clamp(slot.widthMm * 0.06, 1.2, 6), slot.widthMm * 0.15);
    const padY = Math.min(clamp(slot.heightMm * 0.06, 1.0, 6), slot.heightMm * 0.15);
    const availH = Math.max(0.1, slot.heightMm - 2 * padY);
    const bandH = clamp(slot.heightMm * 0.34, Math.min(8, availH), availH);

    let innerY = slot.yMm + slot.heightMm - padY - bandH;
    if (cardText.overlayAlign === 'top') {
      innerY = slot.yMm + padY;
    } else if (cardText.overlayAlign === 'center') {
      innerY = slot.yMm + (slot.heightMm - bandH) / 2;
    }

    const innerTextRect: SlotRect = {
      id: slot.id,
      label: slot.label,
      xMm: slot.xMm + padX,
      yMm: innerY,
      widthMm: Math.max(0.1, slot.widthMm - 2 * padX),
      heightMm: bandH,
    };

    return {
      hasText: true,
      position: 'overlay',
      photoRect,
      textRect,
      innerTextRect,
      bandHeightMm: bandH,
    };
  }

  const requestedFontMm = clamp(cardText.fontSizePt, 10, 42) * (25.4 / 72);
  const rawLineCount = cardText.text.replace(/\r\n?/g, '\n').split('\n').length;
  const lineHint = clamp(rawLineCount, 1, 3);
  const minBandMm = Math.min(slot.heightMm * 0.4, Math.max(slot.heightMm * 0.18, 5.5));
  const bandHeightMm = clamp(
    slot.heightMm * 0.14 + requestedFontMm * 1.45 * lineHint,
    minBandMm,
    slot.heightMm * 0.4,
  );

  const textRect: SlotRect =
    cardText.position === 'above'
      ? {
          ...slot,
          yMm: slot.yMm,
          heightMm: bandHeightMm,
        }
      : {
          ...slot,
          yMm: slot.yMm + slot.heightMm - bandHeightMm,
          heightMm: bandHeightMm,
        };

  const photoRect: SlotRect =
    cardText.position === 'above'
      ? {
          ...slot,
          yMm: slot.yMm + bandHeightMm,
          heightMm: Math.max(0.1, slot.heightMm - bandHeightMm),
        }
      : {
          ...slot,
          yMm: slot.yMm,
          heightMm: Math.max(0.1, slot.heightMm - bandHeightMm),
        };

  const padX = Math.min(clamp(textRect.widthMm * 0.06, 1.0, 5), textRect.widthMm * 0.15);
  const padY = Math.min(clamp(textRect.heightMm * 0.12, 0.5, 3.0), textRect.heightMm * 0.2);

  const innerTextRect: SlotRect = {
    id: slot.id,
    label: slot.label,
    xMm: textRect.xMm + padX,
    yMm: textRect.yMm + padY,
    widthMm: Math.max(0.1, textRect.widthMm - 2 * padX),
    heightMm: Math.max(0.1, textRect.heightMm - 2 * padY),
  };

  return {
    hasText: true,
    position: cardText.position,
    photoRect,
    textRect,
    innerTextRect,
    bandHeightMm,
  };
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) {
    return cachedMeasureCtx;
  }
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

export function measureTextInMm(
  text: string,
  fontFamily: string,
  fontSizeMm: number,
  fontId?: CardFontId,
): number {
  if (!text || fontSizeMm <= 0) return 0;
  const cursiveFactor = fontId === 'script' || fontId === 'handwriting' ? 1.06 : 1.0;

  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = `${fontSizeMm * 10}px ${fontFamily}`;
    const metrics = ctx.measureText(text);
    const bboxWidth =
      (metrics.actualBoundingBoxLeft ?? 0) + (metrics.actualBoundingBoxRight ?? 0);
    const pxWidth = Math.max(metrics.width, bboxWidth);
    return (pxWidth / 10) * cursiveFactor;
  }

  return text.length * fontSizeMm * 0.54 * cursiveFactor;
}

function wrapParagraphs(
  paragraphs: string[],
  maxWidthMm: number,
  fontSizeMm: number,
  measureWidthMm: (s: string, fontSizeMm: number) => number,
): string[] {
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    const pushHardBrokenWord = (word: string) => {
      let chunk = '';
      for (const ch of word) {
        const next = chunk + ch;
        if (chunk.length > 0 && measureWidthMm(next, fontSizeMm) > maxWidthMm + 1e-6) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = next;
        }
      }
      currentLine = chunk;
    };

    for (const word of words) {
      if (!currentLine) {
        if (measureWidthMm(word, fontSizeMm) <= maxWidthMm + 1e-6) {
          currentLine = word;
        } else {
          pushHardBrokenWord(word);
        }
      } else {
        const candidate = `${currentLine} ${word}`;
        if (measureWidthMm(candidate, fontSizeMm) <= maxWidthMm + 1e-6) {
          currentLine = candidate;
        } else {
          lines.push(currentLine);
          if (measureWidthMm(word, fontSizeMm) <= maxWidthMm + 1e-6) {
            currentLine = word;
          } else {
            pushHardBrokenWord(word);
          }
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

function truncateToFitWidth(
  line: string,
  maxWidthMm: number,
  fontSizeMm: number,
  measureWidthMm: (s: string, fontSizeMm: number) => number,
  withEllipsis: boolean,
): string {
  const suffix = withEllipsis ? '…' : '';
  if (measureWidthMm(line + suffix, fontSizeMm) <= maxWidthMm + 1e-6) {
    return line + suffix;
  }
  const chars = Array.from(line);
  while (chars.length > 0) {
    chars.pop();
    const candidate = chars.join('') + suffix;
    if (measureWidthMm(candidate, fontSizeMm) <= maxWidthMm + 1e-6) {
      return candidate;
    }
  }
  if (withEllipsis && measureWidthMm('…', fontSizeMm) <= maxWidthMm + 1e-6) {
    return '…';
  }
  return '';
}

export function fitCardTextLines(
  text: string,
  maxWidthMm: number,
  maxHeightMm: number,
  requestedFontSizeMm: number,
  measureWidthMm: (s: string, fontSizeMm: number) => number,
  lineHeightRatio = 1.24,
): FittedCardText {
  const trimmedInput = text.replace(/\r\n?/g, '\n').trim();
  if (!trimmedInput) {
    return {
      lines: [],
      fontSizeMm: requestedFontSizeMm,
      lineHeightMm: requestedFontSizeMm * lineHeightRatio,
      totalHeightMm: 0,
    };
  }

  const safeMaxW = Math.max(0.5, maxWidthMm);
  const safeMaxH = Math.max(0.5, maxHeightMm);
  const paragraphs = trimmedInput.split('\n');
  const minFontMm = Math.max(0.5, Math.min(requestedFontSizeMm, 1.6, safeMaxH / lineHeightRatio));

  let fontSizeMm = Math.max(minFontMm, requestedFontSizeMm);
  let lines = wrapParagraphs(paragraphs, safeMaxW, fontSizeMm, measureWidthMm);

  for (let step = 0; step < 64; step++) {
    const totalH = lines.length * fontSizeMm * lineHeightRatio;
    const allLinesFitWidth = lines.every(
      (l) => measureWidthMm(l, fontSizeMm) <= safeMaxW + 1e-6,
    );
    if (totalH <= safeMaxH + 1e-6 && allLinesFitWidth) {
      break;
    }
    if (fontSizeMm <= minFontMm + 1e-6) {
      break;
    }
    fontSizeMm = Math.max(minFontMm, fontSizeMm * 0.92);
    lines = wrapParagraphs(paragraphs, safeMaxW, fontSizeMm, measureWidthMm);
  }

  let lineHeightMm = fontSizeMm * lineHeightRatio;
  if (lines.length * lineHeightMm > safeMaxH + 1e-6) {
    const maxLines = Math.max(1, Math.floor((safeMaxH + 1e-6) / lineHeightMm));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = truncateToFitWidth(
        lines[maxLines - 1],
        safeMaxW,
        fontSizeMm,
        measureWidthMm,
        true,
      );
    }
    if (lines.length * lineHeightMm > safeMaxH + 1e-6) {
      fontSizeMm = safeMaxH / (lines.length * lineHeightRatio);
      lineHeightMm = fontSizeMm * lineHeightRatio;
    }
  }

  lines = lines.map((line) =>
    measureWidthMm(line, fontSizeMm) <= safeMaxW + 1e-6
      ? line
      : truncateToFitWidth(line, safeMaxW, fontSizeMm, measureWidthMm, false),
  );

  return {
    lines,
    fontSizeMm,
    lineHeightMm,
    totalHeightMm: lines.length * lineHeightMm,
  };
}

export function layoutCardText(
  innerTextRect: SlotRect,
  cardText: CardTextConfig,
): FittedCardText {
  const fontSpec = getCardFontSpec(cardText.fontId);
  const requestedFontSizeMm = clamp(cardText.fontSizePt, 10, 42) * (25.4 / 72);
  return fitCardTextLines(
    cardText.text,
    innerTextRect.widthMm,
    innerTextRect.heightMm,
    requestedFontSizeMm,
    (s, sizeMm) => measureTextInMm(s, fontSpec.cssFamily, sizeMm, cardText.fontId),
    1.24,
  );
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export async function renderCardTextToPng(
  textRect: SlotRect,
  innerTextRect: SlotRect,
  cardText: CardTextConfig,
  dpi = 300,
): Promise<Uint8Array | null> {
  if (!hasCardText(cardText) || typeof document === 'undefined') {
    return null;
  }

  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  }

  const fitted = layoutCardText(innerTextRect, cardText);
  const pxPerMm = dpi / 25.4;
  const maxCanvasDim = 4096;
  const rawW = textRect.widthMm * pxPerMm;
  const rawH = textRect.heightMm * pxPerMm;
  const capScale = Math.min(1, maxCanvasDim / Math.max(1, rawW, rawH));
  const scale = pxPerMm * capScale;

  const canvasW = Math.max(1, Math.round(textRect.widthMm * scale));
  const canvasH = Math.max(1, Math.round(textRect.heightMm * scale));

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvasW, canvasH);

  if (cardText.position === 'above' || cardText.position === 'below') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);
  }

  const innerX = (innerTextRect.xMm - textRect.xMm) * scale;
  const innerY = (innerTextRect.yMm - textRect.yMm) * scale;
  const innerW = innerTextRect.widthMm * scale;
  const innerH = innerTextRect.heightMm * scale;

  const fontSpec = getCardFontSpec(cardText.fontId);
  ctx.font = `${fitted.fontSizeMm * scale}px ${fontSpec.cssFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const totalTextHPx = fitted.totalHeightMm * scale;
  let blockTopY = innerY + (innerH - totalTextHPx) / 2;
  if (cardText.position === 'overlay') {
    if (cardText.overlayAlign === 'top') {
      blockTopY = innerY;
    } else if (cardText.overlayAlign === 'bottom') {
      blockTopY = innerY + innerH - totalTextHPx;
    }
  }

  if (cardText.position === 'overlay' && cardText.backdrop && fitted.lines.length > 0) {
    let maxLinePx = 0;
    for (const line of fitted.lines) {
      const m = ctx.measureText(line);
      const w = Math.max(
        m.width,
        (m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? 0),
      );
      if (w > maxLinePx) maxLinePx = w;
    }
    const padScrimX = Math.min(2.2 * scale, Math.max(0, (innerW - maxLinePx) / 2));
    const padScrimY = Math.min(1.0 * scale, Math.max(0, (innerH - totalTextHPx) / 2));
    const scrimW = Math.min(innerW, maxLinePx + padScrimX * 2);
    const scrimH = Math.min(innerH, totalTextHPx + padScrimY * 2);
    const scrimX = clamp(innerX + (innerW - scrimW) / 2, innerX, innerX + innerW - scrimW);
    const scrimY = clamp(blockTopY - padScrimY, innerY, innerY + innerH - scrimH);

    ctx.fillStyle = isLightColor(cardText.color)
      ? 'rgba(15, 15, 15, 0.48)'
      : 'rgba(250, 250, 250, 0.74)';
    drawRoundedRectPath(ctx, scrimX, scrimY, scrimW, scrimH, 2.0 * scale);
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, canvasW, canvasH);
  ctx.clip();

  ctx.fillStyle = cardText.color;
  const centerX = innerX + innerW / 2;
  const lineHPx = fitted.lineHeightMm * scale;
  for (let idx = 0; idx < fitted.lines.length; idx++) {
    const lineY = blockTopY + (idx + 0.5) * lineHPx;
    ctx.fillText(fitted.lines[idx], centerX, lineY);
  }
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}
