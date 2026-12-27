import { describe, expect, it } from 'vitest';

import { ChatMessageNotFoundError } from './chat-errors.js';
import type { ChatTranscript } from './chat-transcript.js';
import { forkChatTranscript } from './fork-chat-transcript.js';
import { newChatTranscript } from './new-chat-transcript.js';

const PLAN = { createdAt: '2026-01-02T00:00:00.000Z', newChatId: 'ветка', throughIndex: 2, title: ' Маяк (ветка) ' };

function source(): ChatTranscript {
  const chat = newChatTranscript({
    characterName: 'Ария',
    createdAt: '2026-01-01T00:00:00.000Z',
    id: 'источник',
    lorebookIds: ['мир.json'],
    seedMessages: ['один', 'два', 'три'].map((content) => ({
      content,
      createdAt: '2026-01-01T00:00:00.000Z',
      role: 'user',
    })),
    title: 'Маяк',
    userName: 'Вера',
  });

  return { ...chat, header: { ...chat.header, storedFields: { old_field: 1 }, storedMetadataFields: { note: 2 } } };
}

describe('forkChatTranscript', () => {
  it('keeps the messages up to the chosen one with the bindings of the source, dated by the fork', () => {
    const chat = source();
    const branch = forkChatTranscript(chat, PLAN);

    expect(branch.messages).toEqual(chat.messages.slice(0, 2));
    expect(branch).toMatchObject({
      chatId: 'ветка',
      header: {
        characterName: 'Ария',
        createdAt: PLAN.createdAt,
        lorebookIds: ['мир.json'],
        title: 'Маяк (ветка)',
        updatedAt: PLAN.createdAt,
        userName: 'Вера',
      },
    });
  });

  it('starts the branch with a new header, without the unknown fields of the source header', () => {
    expect(forkChatTranscript(source(), PLAN).header).toMatchObject({ storedFields: {}, storedMetadataFields: {} });
  });

  it.each([0, 4])('refuses message %i, which the chat does not have', (throughIndex) => {
    expect(() => forkChatTranscript(source(), { ...PLAN, throughIndex })).toThrow(ChatMessageNotFoundError);
  });
});
