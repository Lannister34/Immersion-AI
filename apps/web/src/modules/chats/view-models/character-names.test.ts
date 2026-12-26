import { describe, expect, it } from 'vitest';

import { buildChatSummary } from '../../../test-support/chat-summary-fixture';
import { characterNamesById } from './character-names';

const CARD = {
  avatarUrl: null,
  chatCount: 0,
  id: 'лиара.json',
  lastChatAt: null,
  name: 'Лиара сейчас',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('characterNamesById', () => {
  it('takes the name stored in the first chat of the list that has one', () => {
    const chats = [
      buildChatSummary({ characterId: 'лиара.json', characterName: null }),
      buildChatSummary({ characterId: 'лиара.png', characterName: 'Новое имя' }),
      buildChatSummary({ characterId: 'лиара.json', characterName: 'Старое имя' }),
      buildChatSummary({ characterId: null, characterName: 'Из импорта' }),
    ];

    expect([...characterNamesById(chats, [CARD])]).toEqual([['лиара.json', 'Новое имя']]);
  });

  it('falls back to the name on the card for a character without chats', () => {
    expect(characterNamesById([], [CARD]).get('лиара.json')).toBe('Лиара сейчас');
    expect(characterNamesById([], [{ ...CARD, id: 'лиара.JSON' }]).get('лиара.json')).toBe('Лиара сейчас');
  });
});
