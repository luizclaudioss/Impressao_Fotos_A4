const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

/**
 * Checks ISO BMFF `ftyp` header magic bytes for HEIC/HEIF container brands.
 */
export function isHeicBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const view = new DataView(buffer);

  const boxSize = view.getUint32(0, false);
  if (boxSize < 12) return false;

  // 'ftyp' = 0x66747970
  if (view.getUint32(4, false) !== 0x66747970) return false;

  const majorBrand = readFourCC(view, 8);
  if (HEIC_BRANDS.has(majorBrand)) return true;

  const ftypEnd = Math.min(boxSize, buffer.byteLength);
  for (let offset = 16; offset + 4 <= ftypEnd; offset += 4) {
    const brand = readFourCC(view, offset);
    if (HEIC_BRANDS.has(brand)) return true;
  }

  return false;
}

export function isHeicFile(file: File, buffer?: ArrayBuffer): boolean {
  if (/^image\/(heic|heif)(-sequence)?$/i.test(file.type)) {
    return true;
  }
  if (/\.(heic|heif)$/i.test(file.name)) {
    return true;
  }
  if (buffer && isHeicBuffer(buffer)) {
    return true;
  }
  return false;
}

/**
 * Decodes an iPhone/macOS HEIC/HEIF photo client-side at full native resolution
 * into a lossless PNG File so it renders cleanly in browser previews and embeds
 * without recompression in pdf-lib.
 */
export async function convertHeicToLosslessPng(file: File): Promise<File> {
  try {
    const { heicTo } = await import('heic-to');
    const pngBlob = await heicTo({
      blob: file,
      type: 'image/png',
    });

    const pngName = file.name.replace(/\.(heic|heif)$/i, '') + '.png';
    return new File([pngBlob], pngName, { type: 'image/png' });
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(
      `Não foi possível decodificar o arquivo HEIC "${file.name}". Verifique se a imagem não está corrompida${detail}.`,
    );
  }
}
