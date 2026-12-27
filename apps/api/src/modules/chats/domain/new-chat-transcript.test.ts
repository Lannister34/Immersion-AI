import { describe, expect, it } from 'vitest';

import { createDefaultChatGenerationSettings, createDefaultChatWorldNotes } from './chat-records.js';
import { type NewChatInput, newChatTranscript } from './new-chat-transcript.js';

const CREATED_AT = '2026-01-01T00:00:00.000Z';
const PLAIN_CHAT: NewChatInput = { createdAt: CREATED_AT, id: 'новый', title: 'Маяк', userName: 'Вера' };

describe('newChatTranscript', () => {
  it('starts an empty chat with the default settings and notes, dated by its creation', () => {
    expect(newChatTranscript(PLAIN_CHAT)).toMatchObject({
      chatId: 'новый',
      header: {
        characterId: null,
        createdAt: CREATED_AT,
        generationSettings: createDefaultChatGenerationSettings(),
        lorebookIds: [],
        scenarioId: null,
        title: 'Маяк',
        updatedAt: CREATED_AT,
        userName: 'Вера',
        worldNotes: createDefaultChatWorldNotes(),
      },
      messages: [],
    });
  });

  it('stores trimmed names and reads a blank one as absent', () => {
    const { header } = newChatTranscript({
      ...PLAIN_CHAT,
      characterId: ' aria.json ',
      characterName: '   ',
      title: '  Маяк  ',
      userName: '',
    });

    expect(header).toMatchObject({ characterId: 'aria.json', characterName: null, title: 'Маяк', userName: null });
  });

  it('seeds messages the way a stored line reads them back', () => {
    const { messages } = newChatTranscript({
      ...PLAIN_CHAT,
      seedMessages: [
        { content: 'Привет', createdAt: CREATED_AT, reasoning: '  ', role: 'assistant' },
        {
          attachments: [{ id: 'a.png', mimeType: 'image/png' }],
          content: 'Сцена',
          createdAt: CREATED_AT,
          reasoning: 'мысль',
          role: 'system',
          stoppedAtTokenLimit: true,
        },
      ],
    });

    expect(messages).toMatchObject([
      { content: 'Привет', reasoning: null, role: 'assistant', stoppedAtTokenLimit: false },
      { attachments: [], content: 'Сцена', reasoning: null, role: 'system', stoppedAtTokenLimit: false },
    ]);
  });
});
