import type { ChatSummaryDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { buildChatSummary } from '../../../test-support/chat-summary-fixture';
import { buildCharacterChips } from './character-chips';
import type { ChatListFilter } from './chat-list-filter';

const ALL: ChatListFilter = { kind: 'all' };
const NAMES = new Map([
  ['a.json', 'Лиара'],
  ['b.json', 'Лиара'],
]);

function chatWith(characterId: string | null): ChatSummaryDto {
  return buildChatSummary({ characterId });
}

function shown(chats: readonly ChatSummaryDto[], filter: ChatListFilter): (readonly [string, number])[] {
  return buildCharacterChips(chats, filter, NAMES).map(({ count, label }) => [label, count]);
}

describe('buildCharacterChips', () => {
  it('gives two characters of one name a chip each', () => {
    const chips = buildCharacterChips([chatWith('a.json'), chatWith('b.json'), chatWith('a.json')], ALL, NAMES);

    expect(chips.map(({ count, label }) => [label, count])).toEqual([
      ['Лиара', 2],
      ['Лиара', 1],
    ]);
    expect(new Set(chips.map(({ key }) => key)).size).toBe(2);
    expect(chips.map(({ filter }) => filter)).toEqual([
      { kind: 'character', characterId: 'a.json' },
      { kind: 'character', characterId: 'b.json' },
    ]);
  });

  it('counts chats from before and after the JSON cards on one chip', () => {
    expect(shown([chatWith('a.png'), chatWith('a.json')], ALL)).toEqual([['Лиара', 2]]);
  });

  it('presses the chip of the card when the address spells its id otherwise', () => {
    expect(shown([chatWith('a.json')], { kind: 'character', characterId: 'a.JSON' })).toEqual([['Лиара', 1]]);
  });

  it('gives the free chats one chip, apart from a character whose id is «free»', () => {
    expect(shown([chatWith(null), chatWith('free'), chatWith(null)], ALL)).toEqual([
      ['Свободный', 2],
      ['Персонаж', 1],
    ]);
  });

  it('shows six chips, and an active one beyond them as the seventh', () => {
    const chats = ['1', '2', '3', '4', '5', '6', '7', 'b.json'].map(chatWith);

    expect(buildCharacterChips(chats, ALL, NAMES)).toHaveLength(6);
    const chips = buildCharacterChips(chats, { kind: 'character', characterId: 'b.json' }, NAMES);
    expect(chips).toHaveLength(7);
    expect(chips.at(-1)).toMatchObject({ count: 1, label: 'Лиара' });
  });

  it('keeps the chip of an active filter without chats, also when nobody knows the name', () => {
    expect(shown([], { kind: 'character', characterId: 'a.json' })).toEqual([['Лиара', 0]]);
    expect(shown([], { kind: 'character', characterId: 'deleted.json' })).toEqual([['Персонаж', 0]]);
    expect(shown([chatWith('a.json')], { kind: 'free' })).toEqual([
      ['Лиара', 1],
      ['Свободный', 0],
    ]);
    expect(shown([], ALL)).toEqual([]);
  });
});
