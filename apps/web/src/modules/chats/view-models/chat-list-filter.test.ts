import { describe, expect, it } from 'vitest';

import { buildChatSummary } from '../../../test-support/chat-summary-fixture';
import { type ChatListFilter, filterChats } from './chat-list-filter';

const RENAMED_OLD = buildChatSummary({ id: 'old', characterId: 'лиара.json', characterName: 'Лиара' });
const RENAMED_NEW = buildChatSummary({ id: 'new', characterId: 'лиара.json', characterName: 'Лиара Т’Сони' });
const NAMESAKE = buildChatSummary({ id: 'namesake', characterId: 'лиара-2.json', characterName: 'Лиара' });
const FREE = buildChatSummary({ id: 'free' });
const IMPORTED = buildChatSummary({ id: 'imported', characterName: 'Лиара' });
const CHATS = [RENAMED_NEW, RENAMED_OLD, NAMESAKE, FREE, IMPORTED];

function foundIds(filter: ChatListFilter, chats = CHATS): string[] {
  return filterChats(chats, filter).map(({ id }) => id);
}

describe('filterChats', () => {
  it('finds the chats of a renamed character by id and keeps a namesake apart', () => {
    expect(foundIds({ kind: 'character', characterId: 'лиара.json' })).toEqual(['new', 'old']);
    expect(foundIds({ kind: 'character', characterId: 'лиара-2.json' })).toEqual(['namesake']);
  });

  it('finds chats bound to the card image from before the JSON cards, which the chat count of the card includes', () => {
    const legacy = buildChatSummary({ id: 'legacy', characterId: 'лиара.png', characterName: 'Лиара' });

    expect(foundIds({ kind: 'character', characterId: 'лиара.json' }, [RENAMED_OLD, legacy])).toEqual([
      'old',
      'legacy',
    ]);
  });

  it('takes the id of the address and the id of the chat for one card in any spelling of the extension', () => {
    expect(foundIds({ kind: 'character', characterId: 'лиара.JSON' })).toEqual(['new', 'old']);
    expect(foundIds({ kind: 'character', characterId: 'лиара.png' })).toEqual(['new', 'old']);
  });

  it('counts as free every chat without a character id, also an imported one that names a character', () => {
    expect(foundIds({ kind: 'free' })).toEqual(['free', 'imported']);
  });

  it('does not take a character whose id reads like a filter kind for the free chats', () => {
    const chats = [FREE, buildChatSummary({ id: 'tricky', characterId: 'free', characterName: 'Свободный' })];

    expect(foundIds({ kind: 'character', characterId: 'free' }, chats)).toEqual(['tricky']);
    expect(foundIds({ kind: 'free' }, chats)).toEqual(['free']);
  });

  it('keeps every chat when nothing is filtered, and none for an unknown character', () => {
    expect(foundIds({ kind: 'all' })).toEqual(CHATS.map(({ id }) => id));
    expect(foundIds({ kind: 'character', characterId: 'missing.json' })).toEqual([]);
  });
});
