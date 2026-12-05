import type { RotationDeg } from '../types';

/**
 * Parses JPEG APP1 EXIF Orientation tag (0x0112) from raw file bytes.
 * Returns 1..8, defaulting to 1 for non-JPEG files or missing/malformed EXIF.
 */
export function readJpegExifOrientation(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  if (view.byteLength < 4) return 1;
  // Must start with JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) return 1;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    // Stop at SOS (0xFFDA) or EOI (0xFFD9)
    if (marker === 0xffda || marker === 0xffd9) break;
    // Skip padding or non-marker bytes
    if ((marker & 0xff00) !== 0xff00) break;
    // Standalone markers without length
    if (marker === 0xff01 || (marker >= 0xffd0 && marker <= 0xffd7)) {
      continue;
    }

    if (offset + 2 > view.byteLength) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > view.byteLength) break;

    if (marker === 0xffe1) {
      // APP1 segment: check "Exif\0\0" header
      if (
        segmentLength >= 14 &&
        view.getUint32(offset + 2, false) === 0x45786966 &&
        view.getUint16(offset + 6, false) === 0x0000
      ) {
        const tiffStart = offset + 8;
        return parseTiffOrientation(view, tiffStart, offset + segmentLength);
      }
    }

    offset += segmentLength;
  }

  return 1;
}

function parseTiffOrientation(
  view: DataView,
  tiffStart: number,
  segmentEnd: number,
): number {
  if (tiffStart + 8 > segmentEnd) return 1;

  const byteOrder = view.getUint16(tiffStart, false);
  let littleEndian: boolean;
  if (byteOrder === 0x4949) {
    littleEndian = true; // "II"
  } else if (byteOrder === 0x4d4d) {
    littleEndian = false; // "MM"
  } else {
    return 1;
  }

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return 1;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifdStart = tiffStart + ifd0Offset;
  if (ifdStart + 2 > segmentEnd) return 1;

  const entryCount = view.getUint16(ifdStart, littleEndian);
  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdStart + 2 + i * 12;
    if (entryOffset + 12 > segmentEnd) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x0112) {
      const orientation = view.getUint16(entryOffset + 8, littleEndian);
      return orientation >= 1 && orientation <= 8 ? orientation : 1;
    }
  }

  return 1;
}

/**
 * Maps standard EXIF orientations (1, 3, 6, 8) to clockwise rotation in degrees
 * required to bring raw pixels upright. Mirrored orientations (2, 4, 5, 7) return null
 * so the caller can fall back to canvas rasterization.
 */
export function exifOrientationToCwDegrees(orientation: number): RotationDeg | null {
  switch (orientation) {
    case 1:
      return 0;
    case 3:
      return 180;
    case 6:
      return 90;
    case 8:
      return 270;
    default:
      return null;
  }
}
