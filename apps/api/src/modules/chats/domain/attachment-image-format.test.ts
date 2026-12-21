import { describe, expect, it } from 'vitest';

import { buildPng } from '../../../test-support/png-image.js';
import { attachmentRecordOf, detectImageMimeType } from './attachment-image-format.js';
import { ChatAttachmentNotFoundError } from './chat-errors.js';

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
    ['a RIFF container that is not WebP', Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVE', 'latin1')],
    ['a GIF', Buffer.from('GIF89a', 'ascii')],
    ['text outside ASCII', Buffer.from('картинка.png', 'utf8')],
  ])('rejects other content: %s', (_label, bytes) => {
    expect(detectImageMimeType(bytes)).toBeNull();
  });
});

describe('attachmentRecordOf', () => {
  it.each([
    ['a.png', 'image/png'],
    ['a.jpg', 'image/jpeg'],
    ['a.jpeg', 'image/jpeg'],
    ['a.webp', 'image/webp'],
    ['фото 1.PNG', 'image/png'],
  ])('reads the image type of %j from its extension', (attachmentId, mimeType) => {
    expect(attachmentRecordOf(attachmentId)).toEqual({ id: attachmentId, mimeType });
  });

  it.each([
    'a.gif',
    'a',
    'png',
    'a.png.txt',
  ])('refuses %j, whose extension names no supported image type', (attachmentId) => {
    expect(() => attachmentRecordOf(attachmentId)).toThrow(ChatAttachmentNotFoundError);
  });
});
