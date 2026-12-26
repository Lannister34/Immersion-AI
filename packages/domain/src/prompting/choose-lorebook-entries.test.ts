import { describe, expect, it } from 'vitest';

import { buildLorebookSections } from './build-lorebook-sections.js';
import { chooseLorebookEntries } from './choose-lorebook-entries.js';
import { lorebookCharge } from './lorebook-charge.js';
import { listChargedLorebookTexts } from './lorebook-texts.js';
import type { TriggeredLorebook, TriggeredLorebookEntry } from './select-triggered-lorebooks.js';

const HEADING_TOKENS = 5;

function entry(content: string, priority = 0): TriggeredLorebookEntry {
  return { content, keys: ['ключ'], priority };
}

function lorebook(name: string, ...entries: TriggeredLorebookEntry[]): TriggeredLorebook {
  return { entries, name };
}

function tokensOf(chargedText: string): number {
  const size = /\+(\d+)\n$/u.exec(chargedText)?.[1];

  return size === undefined ? HEADING_TOKENS : Number(size);
}

function keptWithin(tokens: number, lorebooks: readonly TriggeredLorebook[]): string[][] {
  return chooseLorebookEntries(lorebooks, { tokens, tokensOf }).map(({ entries, name }) => [
    name,
    ...entries.map(({ content }) => content),
  ]);
}

describe('chooseLorebookEntries', () => {
  it('drops the lowest priority first, across all lorebooks, and keeps the order of the prompt', () => {
    const lorebooks = [
      lorebook('Гавань', entry('маяк+10', 7), entry('причал+10', 1)),
      lorebook('Лес', entry('дуб+10', 9), entry('тропа+10', 3)),
    ];

    expect(keptWithin(50, lorebooks)).toEqual([
      ['Гавань', 'маяк+10', 'причал+10'],
      ['Лес', 'дуб+10', 'тропа+10'],
    ]);
    expect(keptWithin(49, lorebooks)).toEqual([
      ['Гавань', 'маяк+10'],
      ['Лес', 'дуб+10', 'тропа+10'],
    ]);
    expect(keptWithin(39, lorebooks)).toEqual([
      ['Гавань', 'маяк+10'],
      ['Лес', 'дуб+10'],
    ]);
  });

  it('chooses the same entries again within exactly what they are charged for, twins included', () => {
    const lorebooks = [
      lorebook('Гавань', entry('маяк+10', 7), entry('маяк+10', 7), entry('причал+30', 5)),
      lorebook('Лес', entry('дуб+10', 3)),
    ];

    for (let tokens = 0; tokens <= 80; tokens += 1) {
      const kept = chooseLorebookEntries(lorebooks, { tokens, tokensOf });
      const charge = lorebookCharge(kept, tokensOf);

      expect(charge).toBeLessThanOrEqual(tokens);
      expect(chooseLorebookEntries(lorebooks, { tokens: charge, tokensOf })).toEqual(kept);
    }
  });

  it('between equal priorities drops the entry that comes later in the prompt', () => {
    const lorebooks = [
      lorebook('Гавань', entry('маяк+10'), entry('причал+10')),
      lorebook('Лес', entry('дуб+10'), entry('тропа+10')),
    ];

    expect(keptWithin(49, lorebooks)).toEqual([
      ['Гавань', 'маяк+10', 'причал+10'],
      ['Лес', 'дуб+10'],
    ]);
    expect(keptWithin(24, lorebooks)).toEqual([['Гавань', 'маяк+10']]);
  });

  it('a lorebook without a kept entry disappears, and its heading is not charged', () => {
    const lorebooks = [lorebook('Лес', entry('дуб+10', 1)), lorebook('Гавань', entry('маяк+10', 2))];

    expect(keptWithin(29, lorebooks)).toEqual([['Гавань', 'маяк+10']]);
    expect(keptWithin(15, lorebooks)).toEqual([['Гавань', 'маяк+10']]);
    expect(keptWithin(14, lorebooks)).toEqual([]);
  });

  it('an entry larger than the room lets a smaller one of a lower priority stay', () => {
    const lorebooks = [lorebook('Гавань', entry('хроника+500', 9), entry('маяк+10', 2), entry('причал+10', 1))];

    expect(keptWithin(20, lorebooks)).toEqual([['Гавань', 'маяк+10']]);
  });

  it('tells apart lorebooks that share a name and a lorebook that is bound twice', () => {
    const harbour = lorebook('Гавань', entry('маяк+10', 2));

    expect(keptWithin(30, [harbour, lorebook('Гавань', entry('чайка+10', 1)), harbour])).toEqual([
      ['Гавань', 'маяк+10'],
      ['Гавань', 'маяк+10'],
    ]);
  });

  it('keeps nothing without room or without lorebooks', () => {
    expect(keptWithin(-1, [lorebook('Гавань', entry('пусто+0'))])).toEqual([]);
    expect(keptWithin(100, [])).toEqual([]);
  });

  it('charges at least every character the sections are written with', () => {
    const lorebooks = [
      lorebook('Гавань 🌊', entry('Маяк\nпогас.'), entry('Ёлка у причала.')),
      lorebook('Лес', entry('Тропа заросла.')),
    ];
    const written = `World context:\n${buildLorebookSections(lorebooks).join('\n\n')}\n\n`;

    expect(listChargedLorebookTexts(lorebooks).join('').length).toBeGreaterThanOrEqual(written.length);
  });

  it('lists a text that is charged twice once', () => {
    const harbour = lorebook('Гавань', entry('Маяк погас.'), entry('Маяк погас.'));

    expect(listChargedLorebookTexts([harbour, harbour])).toHaveLength(2);
  });
});
