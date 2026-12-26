import { describe, expect, it } from 'vitest';

import type { CharacterRecord } from './application/character-card-store.js';
import type { CharacterChatUsageRecord } from './application/character-chat-stats.js';
import { chatUsageByCard, listCharacters } from './application/list-characters.js';

function usage(chatCount: number, lastChatAt: string | null): CharacterChatUsageRecord {
  return { chatCount, lastChatAt };
}

function record(id: string, name: string, updatedAt: string): CharacterRecord {
  return {
    createdAt: null,
    description: 'Текст карточки.',
    exampleDialogue: '',
    firstMessage: '',
    id,
    name,
    personality: '',
    scenario: '',
    systemPrompt: '',
    tags: [],
    updatedAt,
  };
}

describe('chatUsageByCard', () => {
  it('sums chats bound before and after the move to JSON cards', () => {
    const stats = new Map([
      ['Лена.json', usage(2, '2026-07-01T10:00:00.000Z')],
      ['Лена.png', usage(3, '2026-07-20T10:00:00.000Z')],
    ]);

    expect(chatUsageByCard(stats).get('Лена.json')).toEqual({
      chatCount: 5,
      lastChatAt: '2026-07-20T10:00:00.000Z',
    });
  });

  it('keeps the usage of an unrelated character out of the count', () => {
    const stats = new Map([['Ember.png', usage(4, '2026-07-20T10:00:00.000Z')]]);

    expect(chatUsageByCard(stats).get('Лена.json')).toBeUndefined();
  });
});

describe('listCharacters', () => {
  it('counts the chats of a card file named with an upper-case extension', async () => {
    const stats = new Map([
      ['Лена.JSON', usage(2, '2026-11-01T10:00:00.000Z')],
      ['Лена.png', usage(3, '2026-11-03T10:00:00.000Z')],
    ]);

    const response = await listCharacters({
      characterAvatars: { versionsOf: () => Promise.resolve(new Map()) },
      characterCards: { list: () => Promise.resolve([record('Лена.JSON', 'Лена', '2026-11-02T10:00:00.000Z')]) },
      chatStats: { getCharacterChatStats: () => Promise.resolve(stats) },
    });

    expect(response.items).toMatchObject([{ chatCount: 5, id: 'Лена.JSON', lastChatAt: '2026-11-03T10:00:00.000Z' }]);
  });

  it('merges chat counts and last chat time into the list', async () => {
    const stored = [
      record('Лена.json', 'Лена', '2026-11-02T10:00:00.000Z'),
      record('Ember.json', 'Ember', '2026-11-01T10:00:00.000Z'),
    ];
    const stats = new Map([['Лена.png', usage(3, '2026-11-03T10:00:00.000Z')]]);

    const response = await listCharacters({
      characterAvatars: { versionsOf: () => Promise.resolve(new Map([['Ember.json', 1]])) },
      characterCards: { list: () => Promise.resolve(stored) },
      chatStats: { getCharacterChatStats: () => Promise.resolve(stats) },
    });

    expect(response.items).toEqual([
      {
        avatarUrl: null,
        chatCount: 3,
        id: 'Лена.json',
        lastChatAt: '2026-11-03T10:00:00.000Z',
        name: 'Лена',
        updatedAt: '2026-11-02T10:00:00.000Z',
      },
      {
        avatarUrl: '/api/characters/Ember.json/avatar?v=1',
        chatCount: 0,
        id: 'Ember.json',
        lastChatAt: null,
        name: 'Ember',
        updatedAt: '2026-11-01T10:00:00.000Z',
      },
    ]);
  });
});
