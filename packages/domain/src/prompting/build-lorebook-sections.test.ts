import { describe, expect, it } from 'vitest';

import { buildLorebookSections } from './build-lorebook-sections.js';

describe('buildLorebookSections', () => {
  it('writes one section per lorebook, even when two share a name, with the text as it is', () => {
    expect(
      buildLorebookSections([
        {
          entries: [
            { content: 'Ёлка\nдо потолка.', keys: ['Ёлка', ' ', ' Хвоя '], priority: 5 },
            { content: 'Лёд тонок.', keys: ['лёд'], priority: 0 },
          ],
          name: 'Зима',
        },
        { entries: [{ content: 'Снег глубок.', keys: ['снег'], priority: 100 }], name: 'Зима' },
      ]),
    ).toEqual([
      'Lorebook «Зима»:\n- (Ёлка,  ,  Хвоя ): Ёлка\nдо потолка.\n- (лёд): Лёд тонок.',
      'Lorebook «Зима»:\n- (снег): Снег глубок.',
    ]);
  });

  it('writes nothing when no lorebook fired', () => {
    expect(buildLorebookSections([])).toEqual([]);
  });
});
