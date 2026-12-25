import { describe, expect, it } from 'vitest';

import { searchCatalog } from './catalog-search';

interface Item {
  name: string;
  tags: string[];
}

function item(name: string, ...tags: string[]): Item {
  return { name, tags };
}

function namesFound(items: readonly Item[], query: string): string[] {
  return searchCatalog(items, query, ({ name, tags }) => [name, ...tags]).map(({ name }) => name);
}

describe('searchCatalog', () => {
  it.each([
    ['Ёжик', 'ежик'],
    ['Ежик', 'ёжик'],
    ['ёжик', 'ЕЖИК'],
    ['Е\u0308жик', 'ёжик'],
    ['Ёжик', 'е\u0308ж'],
    ['Йод', 'и\u0306од'],
  ])('%j matches the query %j', (name, query) => {
    expect(namesFound([item(name), item('Маяк')], query)).toEqual([name]);
  });

  it('keeps й and и apart', () => {
    expect(namesFound([item('Мир'), item('Майор')], 'маи')).toEqual([]);
  });

  it('returns every item for a query of spaces', () => {
    expect(namesFound([item('Маяк'), item('Гавань')], '   ')).toEqual(['Маяк', 'Гавань']);
  });

  it('matches within one text, never across the end of one and the start of the next', () => {
    const items = [item('Старый маяк', 'море')];

    expect(namesFound(items, 'мор')).toEqual(['Старый маяк']);
    expect(namesFound(items, 'маяк море')).toEqual([]);
  });

  it('takes the characters of a pattern literally', () => {
    expect(namesFound([item('Маяк (копия)'), item('Маяк')], '(к')).toEqual(['Маяк (копия)']);
    expect(namesFound([item('Маяк')], '.*')).toEqual([]);
  });

  it.each([
    ['ё.txt', ['ёж ё.txt']],
    ['ж', ['ёж ё.txt']],
    ['.t', []],
    ['txt', ['txt.txt']],
  ])('counts a match that starts before the ending every text shares, never one inside it: %j', (query, expected) => {
    const files = ['ёж ё.txt', 'txt.txt'];

    expect(searchCatalog(files, query, (text) => [{ sharedEnding: '.txt', text }])).toEqual(expected);
  });
});
