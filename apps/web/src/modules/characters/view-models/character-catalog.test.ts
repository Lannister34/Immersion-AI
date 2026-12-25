import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { describe, expect, it } from 'vitest';

import { CHARACTER_ORDER, searchCharacters } from './character-catalog';

function character(id: string, name: string, updatedAt = '2026-10-01T09:00:00.000Z'): CharacterSummaryDto {
  return { avatarUrl: null, chatCount: 0, id, lastChatAt: null, name, updatedAt };
}

const KEEPER = character('mayak-01.json', 'Смотритель');
const HEDGEHOG = character('Ёжик.JSON', 'Туман');
const DOTTED = character('Mr..json', 'Мистер');
const CHARACTERS = [KEEPER, HEDGEHOG, DOTTED];

describe('searchCharacters', () => {
  it.each([
    ['part of its name', 'смотр', KEEPER],
    ['part of its file name', 'MAYAK', KEEPER],
    ['its whole file name', 'mayak-01.json', KEEPER],
    ['its file name with ё typed as е and another extension case', 'ежик.json', HEDGEHOG],
    ['a file name that keeps a dot before the extension', 'mr..json', DOTTED],
  ])('finds a character by %s', (_case, query, expected) => {
    expect(searchCharacters(CHARACTERS, query)).toEqual([expected]);
  });

  it('keeps showing the character while its whole file name is being typed', () => {
    const fileName = 'mayak-01.json';

    for (let typed = 1; typed <= fileName.length; typed += 1) {
      expect(searchCharacters(CHARACTERS, fileName.slice(0, typed))).toContain(KEEPER);
    }
  });

  it('does not take a file name typed whole for a character of that name in another file', () => {
    expect(searchCharacters(CHARACTERS, 'Смотритель.json')).toEqual([]);
  });

  it.each([
    'json',
    '.json',
    ' .json ',
    '.JSON',
    'js',
  ])('does not match the extension every card file shares: %j', (query) => {
    expect(searchCharacters(CHARACTERS, query)).toEqual([]);
  });

  it('finds a card whose own file name holds the word json', () => {
    const jsonCard = character('json-герой.json', 'Герой');

    expect(searchCharacters([...CHARACTERS, jsonCard], 'json')).toEqual([jsonCard]);
  });
});

describe('CHARACTER_ORDER', () => {
  const second = character('a.json', 'Клон 2', '2026-10-01T09:00:00.000Z');
  const tenth = character('b.json', 'Клон 10', '2026-10-02T09:00:00.000Z');

  it('orders by name with numbers by value', () => {
    expect([tenth, second].sort(CHARACTER_ORDER.name)).toEqual([second, tenth]);
  });

  it('orders by the last change, newest first', () => {
    expect([second, tenth].sort(CHARACTER_ORDER.updated)).toEqual([tenth, second]);
  });
});
