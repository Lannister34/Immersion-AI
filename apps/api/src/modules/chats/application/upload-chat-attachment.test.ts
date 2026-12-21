import { describe, expect, it } from 'vitest';

import { buildPng } from '../../../test-support/png-image.js';
import { ChatNotFoundError } from '../domain/chat-errors.js';
import { uploadChatAttachment } from './upload-chat-attachment.js';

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
