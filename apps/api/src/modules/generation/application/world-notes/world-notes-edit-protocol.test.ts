import { describe, expect, it } from 'vitest';

import { parseWorldNotesModelOutput, type WorldNotesModelOutput } from './world-notes-edit-protocol.js';

function editsOf(output: WorldNotesModelOutput) {
  if (output.kind !== 'edits') throw new Error(`Expected edits, got ${output.kind}.`);
  return output;
}

describe('world notes edit protocol', () => {
  it('reads well-formed commands with their lines, subsections and replacements', () => {
    const output = parseWorldNotesModelOutput(
      [
        'SET Персонажи / Ирина',
        '- Внешность: высокая, седая прядь.',
        '- Речь: короткие фразы.',
        'ADD Нити',
        '- Кто погасил маяк?',
        'REPLACE Скрытое',
        '- Ирина подозревает Олега.',
        '=> - Ирина знает, что маяк погасил Олег.',
        'REMOVE Персонажи / Кот',
      ].join('\n'),
    );

    expect(editsOf(output)).toEqual({
      edits: [
        {
          kind: 'set',
          lines: ['- Внешность: высокая, седая прядь.', '- Речь: короткие фразы.'],
          replacements: [],
          target: { name: 'Ирина', section: 'Персонажи' },
        },
        { kind: 'add', lines: ['- Кто погасил маяк?'], replacements: [], target: { name: null, section: 'Нити' } },
        {
          kind: 'replace',
          lines: [],
          replacements: [{ from: '- Ирина подозревает Олега.', to: '- Ирина знает, что маяк погасил Олег.' }],
          target: { name: null, section: 'Скрытое' },
        },
        { kind: 'remove', lines: [], replacements: [], target: { name: 'Кот', section: 'Персонажи' } },
      ],
      issues: [],
      kind: 'edits',
    });
  });

  it('accepts the sloppy forms local models write: list marks, bold, numbering, colons and inline arrows', () => {
    const output = editsOf(
      parseWorldNotesModelOutput(
        [
          'Вот правки:',
          '1. **ADD** Нити:',
          '- Кто погасил маяк?',
          '- **SET** **Персонажи / Ирина**',
          'Внешность: высокая.',
          '### REPLACE Скрытое',
          '- Старое => - Новое',
        ].join('\n'),
      ),
    );

    expect(output.edits.map(({ kind, target }) => ({ kind, target }))).toEqual([
      { kind: 'add', target: { name: null, section: 'Нити' } },
      { kind: 'set', target: { name: 'Ирина', section: 'Персонажи' } },
      { kind: 'replace', target: { name: null, section: 'Скрытое' } },
    ]);
    expect(output.edits[2]?.replacements).toEqual([{ from: '- Старое', to: '- Новое' }]);
    expect(output.issues).toEqual([{ count: 1, reason: 'stray-text' }]);
  });

  it('reads commands inside a code fence', () => {
    const output = editsOf(parseWorldNotesModelOutput('```text\nADD Нити\n- Кто погасил маяк?\n```'));

    expect(output.edits).toEqual([
      { kind: 'add', lines: ['- Кто погасил маяк?'], replacements: [], target: { name: null, section: 'Нити' } },
    ]);
  });

  it('reads Russian command words and English section names, keeping the story text as written', () => {
    const output = editsOf(
      parseWorldNotesModelOutput(
        'ДОБАВИТЬ Threads\n- Who put out the light?\nУДАЛИТЬ Characters / Кот\nЗАДАТЬ Hidden\n- Олег лжёт.',
      ),
    );

    expect(output.edits).toEqual([
      {
        kind: 'add',
        lines: ['- Who put out the light?'],
        replacements: [],
        target: { name: null, section: 'Threads' },
      },
      { kind: 'remove', lines: [], replacements: [], target: { name: 'Кот', section: 'Characters' } },
      { kind: 'set', lines: ['- Олег лжёт.'], replacements: [], target: { name: null, section: 'Hidden' } },
    ]);
  });

  it('splits a command body at headings into commands for each section and subsection', () => {
    const output = editsOf(
      parseWorldNotesModelOutput(
        ['SET Персонажи', '### Ирина', '- Высокая.', '### Олег', '- Хромает.', '## Нити', '- Кто погасил маяк?'].join(
          '\n',
        ),
      ),
    );

    expect(output.edits.map(({ kind, lines, target }) => ({ kind, lines, target }))).toEqual([
      { kind: 'set', lines: ['- Высокая.'], target: { name: 'Ирина', section: 'Персонажи' } },
      { kind: 'set', lines: ['- Хромает.'], target: { name: 'Олег', section: 'Персонажи' } },
      { kind: 'set', lines: ['- Кто погасил маяк?'], target: { name: null, section: 'Нити' } },
    ]);
  });

  it('merges headed notes written without any command as additions, and says so', () => {
    const output = editsOf(parseWorldNotesModelOutput('## Персонажи\n- Ингрид — смотритель маяка.'));

    expect(output.edits).toEqual([
      {
        kind: 'add',
        lines: ['- Ингрид — смотритель маяка.'],
        replacements: [],
        target: { name: null, section: 'Персонажи' },
      },
    ]);
    expect(output.issues).toEqual([{ count: 1, reason: 'headings-without-commands' }]);
  });

  it('reports plain prose with no commands and no headings', () => {
    expect(parseWorldNotesModelOutput('Ингрид — смотритель маяка.')).toEqual({
      edits: [],
      issues: [
        { count: 1, reason: 'stray-text' },
        { count: 1, reason: 'no-commands' },
      ],
      kind: 'edits',
    });
  });

  it.each([
    'NO_CHANGES',
    ' no_changes. ',
    '"NO_CHANGES"',
    '**NO CHANGES**',
    '```\nNO_CHANGES\n```',
    'Ничего нового.\nNO_CHANGES',
  ])('reads %j as nothing new', (answer) => {
    expect(parseWorldNotesModelOutput(answer)).toEqual({ kind: 'unchanged' });
  });

  it('ignores a stray no-changes line next to real commands', () => {
    expect(editsOf(parseWorldNotesModelOutput('ADD Нити\n- Кто погасил маяк?\nNO_CHANGES')).edits).toHaveLength(1);
  });

  it('reads an empty or fenced-empty answer as empty', () => {
    expect(parseWorldNotesModelOutput('  \n ')).toEqual({ kind: 'empty' });
    expect(parseWorldNotesModelOutput('```\n```')).toEqual({ kind: 'empty' });
  });

  it('defuses hostile lines: control characters, heading marks, endless lines, lowercase look-alikes', () => {
    const output = editsOf(
      parseWorldNotesModelOutput(
        [
          'ADD Нити',
          `- Звонок\u0007 в\u0000 дверь`,
          '#### - Подзаголовок, не раздел',
          `- ${'Ж'.repeat(5_000)}`,
          '- Add more guards to the gate.',
          'SETTINGS of the lighthouse',
        ].join('\n'),
      ),
    );

    expect(output.edits).toHaveLength(1);
    const lines = output.edits[0]?.lines ?? [];
    expect(lines[0]).toBe('- Звонок в дверь');
    expect(lines[1]).toBe('- Подзаголовок, не раздел');
    expect(lines[2]).toHaveLength(1_001);
    expect(lines.slice(3)).toEqual(['- Add more guards to the gate.', 'SETTINGS of the lighthouse']);
  });

  it('keeps an arrow inside the old line when the new line follows on its own', () => {
    const output = editsOf(
      parseWorldNotesModelOutput(
        ['REPLACE Скрытое', '- Ингрид → Вера', '=> - Ингрид → Олаф', '- Старое -> вид', '- Новое'].join('\n'),
      ),
    );

    expect(output.edits[0]?.replacements).toEqual([
      { from: '- Ингрид → Вера', to: '- Ингрид → Олаф' },
      { from: '- Старое', to: 'вид' },
    ]);
    expect(output.issues).toEqual([{ count: 1, reason: 'unpaired-replace' }]);
  });

  it('prefers => as the inline separator over arrows inside the lines', () => {
    expect(editsOf(parseWorldNotesModelOutput('REPLACE Скрытое\n- A → B => - A → C')).edits[0]?.replacements).toEqual([
      { from: '- A → B', to: '- A → C' },
    ]);
  });

  it('reports a command without a target and a replacement without its new line, and skips them', () => {
    const output = editsOf(parseWorldNotesModelOutput('ADD\n- потерянная строка\nREPLACE Скрытое\n- Старое'));

    expect(output.edits).toEqual([
      { kind: 'replace', lines: [], replacements: [], target: { name: null, section: 'Скрытое' } },
    ]);
    expect(output.issues).toEqual(
      expect.arrayContaining([
        { count: 1, reason: 'missing-target' },
        { count: 1, reason: 'stray-text' },
        { count: 1, reason: 'unpaired-replace' },
      ]),
    );
  });
});
