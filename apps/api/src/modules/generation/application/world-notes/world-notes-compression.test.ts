import { describe, expect, it } from 'vitest';

import { planWorldNotesCompression } from './world-notes-compression.js';

function lines(prefix: string, count: number, length: number): string {
  return Array.from({ length: count }, (_, index) => `- ${prefix}${index} ${'ж'.repeat(length)}`).join('\n');
}

describe('world notes compression', () => {
  it('asks for nothing while the notes fit the cap', () => {
    expect(planWorldNotesCompression(`## Нити\n${lines('н', 3, 100)}`)).toBeNull();
  });

  it('asks to shorten every section over its budget, the chronicle first, then text from an older layout', () => {
    const text = [
      `Старое начало\n${lines('с', 6, 100)}`,
      `## Персонажи\n### Ирина\n${lines('п', 24, 140)}`,
      `## Нити\n${lines('н', 2, 50)}`,
      `## Хроника\n${lines('х', 20, 100)}`,
    ].join('\n\n');
    const plan = planWorldNotesCompression(text);

    expect(text.length).toBeGreaterThan(6_000);
    expect(plan?.targets.map(({ blockId, limit }) => [blockId, limit])).toEqual([
      ['chronicle', 1_600],
      ['loose', Math.floor((plan?.targets[1]?.length ?? 0) / 2)],
      ['characters', 2_600],
    ]);
    expect(plan?.instruction).toContain(
      `The world notes are ${text.length} characters long, over their limit of 6000.`,
    );
    expect(plan?.instruction).toContain('## Хроника (at most 1600 characters, now');
    expect(plan?.instruction).toContain('## Прочее (at most');
    expect(plan?.instruction).toContain('the text before the first heading, from an older layout)\nСтарое начало');
    expect(plan?.instruction).not.toContain('## Нити');
  });

  it('still asks to shorten the chronicle when the notes pass the cap with every section within its budget', () => {
    const text = [
      `## Персонажи\n${'п'.repeat(2_586)}`,
      `## Скрытое\n${'с'.repeat(988)}`,
      `## Нити\n${'н'.repeat(791)}`,
      `## Хроника\n${'х'.repeat(1_589)}`,
    ].join('\n\n');
    const plan = planWorldNotesCompression(text);

    expect(text.length).toBe(6_003);
    expect(plan?.targets).toEqual([{ blockId: 'chronicle', length: 1_600, limit: 1_597, title: 'Хроника' }]);
  });

  it('opens with the compression rules', () => {
    const plan = planWorldNotesCompression(`## Хроника\n${lines('х', 70, 100)}`);

    expect(plan?.instruction.split('\n\n')[0]).toMatchInlineSnapshot(
      `"[OOC: Pause the story. You are the note keeper of this roleplay now, not the narrator. The world notes are 7490 characters long, over their limit of 6000. Shorten each section below to at most the number of characters given: merge lines and drop minor or repeated details, but keep every name, every secret and every open thread. In Хроника, condense the oldest events the most. Keep the language of the notes and the section names exactly as given. Answer only with commands. For each section write the line SET <section> followed by its new lines; for a section with ### subsections write SET <section> / <name> followed by its new lines, once for each subsection. A section from an older layout may be dropped with the line REMOVE <section>.]"`,
    );
  });
});
