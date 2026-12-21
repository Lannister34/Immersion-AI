import { describe, expect, it, vi } from 'vitest';

import { ChatAttachmentNotFoundError } from '../domain/chat-errors.js';
import { appendUserMessage } from './append-user-message.js';

describe('appendUserMessage', () => {
  it('rejects an image id with an unsupported extension without touching the transcript', async () => {
    const appendGenericChatMessages = vi.fn();

    const appended = appendUserMessage(
      {
        attachmentIds: ['фото.gif'],
        chatId: 'чат',
        content: 'Что на картинке?',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
      { chatRepository: { appendGenericChatMessages }, profile: { getProfileUserName: vi.fn() } },
    );

    await expect(appended).rejects.toBeInstanceOf(ChatAttachmentNotFoundError);
    expect(appendGenericChatMessages).not.toHaveBeenCalled();
  });
});
