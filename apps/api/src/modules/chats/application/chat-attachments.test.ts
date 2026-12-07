import { describe, expect, it } from 'vitest';

import { buildPng } from '../../../test-support/png-image.js';
import { ChatNotFoundError } from './append-chat-messages.js';
import { attachmentRecordOf, ChatAttachmentNotFoundError, uploadChatAttachment } from './chat-attachments.js';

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

describe('uploadChatAttachment', () => {
  it('answers chat not found when the chat is deleted between the check and the queued save', async () => {
    const upload = uploadChatAttachment(
      { chatId: 'чат', contentBase64: buildPng().toString('base64'), mimeType: 'image/png' },
      {
        chatAttachmentStore: { saveAttachment: () => Promise.resolve(false) },
        chatRepository: { chatExists: () => Promise.resolve(true) },
      },
    );

    await expect(upload).rejects.toBeInstanceOf(ChatNotFoundError);
  });
});
