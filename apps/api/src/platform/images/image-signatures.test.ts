import { describe, expect, it } from 'vitest';

import { buildPng } from '../../test-support/png-image.js';
import { detectImageMimeType } from './image-signatures.js';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x1a, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 ', 'ascii'),
]);

describe('detectImageMimeType', () => {
  it('detects PNG, JPEG and WebP by their magic bytes', () => {
    expect(detectImageMimeType(buildPng())).toBe('image/png');
    expect(detectImageMimeType(JPEG_BYTES)).toBe('image/jpeg');
    expect(detectImageMimeType(WEBP_BYTES)).toBe('image/webp');
  });

  it.each([
    ['an empty buffer', Buffer.alloc(0)],
    ['a truncated PNG signature', buildPng().subarray(0, 7)],
    ['a RIFF container that is not WebP', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')])],
    ['a RIFF header cut before its tag', Buffer.from('RIFF', 'ascii')],
    ['a GIF', Buffer.from('GIF89a', 'ascii')],
    ['text outside ASCII', Buffer.from('картинка.png', 'utf8')],
  ])('rejects other content: %s', (_label, bytes) => {
    expect(detectImageMimeType(bytes)).toBeNull();
  });
});
