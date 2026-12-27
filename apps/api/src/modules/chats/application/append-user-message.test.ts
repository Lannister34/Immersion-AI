import { describe, expect, it, vi } from 'vitest';

import { ChatAttachmentNotFoundError } from '../domain/chat-errors.js';
import { appendUserMessage } from './append-user-message.js';

describe('appendUserMessage', () => {
  it('rejects an image id with an unsupported extension without touching the transcript', async () => {
    const mutate = vi.fn();

    const appended = appendUserMessage(
      {
        attachmentIds: ['фото.gif'],
        chatId: 'чат',
        content: 'Что на картинке?',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
      { profile: { getProfileUserName: vi.fn() }, transcripts: { mutate } },
    );

    await expect(appended).rejects.toBeInstanceOf(ChatAttachmentNotFoundError);
    expect(mutate).not.toHaveBeenCalled();
  });
});
