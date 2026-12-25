import { describe, expect, it } from 'vitest';

import { attachmentRecordOf } from './attachment-record-of.js';
import { ChatAttachmentNotFoundError } from './chat-errors.js';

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
