import { describe, expect, it } from 'vitest';

import { parseWorldNotesDocument, renderWorldNotesDocument, worldNotesBlockId } from './world-notes-document.js';
import { WORLD_NOTES_SECTIONS, WORLD_NOTES_SIZE_CAP, worldNotesSectionBudgetTotal } from './world-notes-sections.js';

describe('world notes document', () => {
  it.each([
    ['sectioned text', '## Персонажи\n### Ирина\n- Высокая.\n\n## Нити\n- Кто погасил маяк?\n'],
    ['Windows line endings', '## Персонажи\r\n### Ирина\r\n- Высокая.\r\n\r\n## Нити\r\n- Кто?\r\n'],
    ['mixed line endings and no final newline', 'Старый текст\r\n## Мир\n- Магия.\r\n- Туман 🌫️'],
    ['hand-written text without headings', 'Место действия: маяк.\nПогода: туман.\n'],
    ['headings it does not know and stray subsection marks', '### Без раздела\n# Заголовок\n## Мир\n#### Мелочь\n'],
  ])('renders %s back byte for byte', (_case, text) => {
    expect(renderWorldNotesDocument(parseWorldNotesDocument(text))).toBe(text);
  });

  it('knows the four sections by their Russian and English names, and keeps other text apart', () => {
    const document = parseWorldNotesDocument(
      'Вступление\n## Characters\n### Ирина\n## **Тайны**\n## Нити:\n## Хроника\n## Мир\n## Прочее',
    );

    expect(document.blocks.map((block) => [block.title, block.key, worldNotesBlockId(block)])).toEqual([
      ['Прочее', null, 'loose'],
      ['Characters', 'characters', 'characters'],
      ['**Тайны**', 'hidden', 'hidden'],
      ['Нити:', 'threads', 'threads'],
      ['Хроника', 'chronicle', 'chronicle'],
      ['Мир', null, 'title:мир'],
      ['Прочее', null, 'title:прочее'],
    ]);
    expect(document.blocks[1]?.subsections.map((subsection) => subsection.name)).toEqual(['Ирина']);
  });

  it('gives the sections budgets that add up to the notes cap, characters the largest', () => {
    expect(worldNotesSectionBudgetTotal()).toBe(WORLD_NOTES_SIZE_CAP);
    expect(WORLD_NOTES_SECTIONS.map((spec) => [spec.title, spec.budget])).toEqual([
      ['Персонажи', 2_600],
      ['Скрытое', 1_000],
      ['Нити', 800],
      ['Хроника', 1_600],
    ]);
  });
});
