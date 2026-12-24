import type { ImageMimeType } from '@immersion/contracts/fields';

export const PNG_SIGNATURE: Buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const RIFF_SIGNATURE = Buffer.from('RIFF', 'ascii');
const WEBP_TAG = Buffer.from('WEBP', 'ascii');
const WEBP_TAG_OFFSET = 8;

function hasBytesAt(bytes: Buffer, offset: number, expected: Buffer): boolean {
  return bytes.subarray(offset, offset + expected.length).equals(expected);
}

export function detectImageMimeType(bytes: Buffer): ImageMimeType | null {
  if (hasBytesAt(bytes, 0, PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (hasBytesAt(bytes, 0, JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  if (hasBytesAt(bytes, 0, RIFF_SIGNATURE) && hasBytesAt(bytes, WEBP_TAG_OFFSET, WEBP_TAG)) {
    return 'image/webp';
  }
  return null;
}
