import { describe, expect, it } from 'vitest';

import { applyWorldNotesEdits } from './apply-world-notes-edits.js';
import type { WorldNotesEdit } from './world-notes-edit.js';
import type { ApplyWorldNotesEditsOptions } from './world-notes-edit-applier.js';
import { parseWorldNotesModelOutput } from './world-notes-edit-protocol.js';

const OPEN: ApplyWorldNotesEditsOptions = { chronicleOpen: true, pinned: '' };
const CLOSED: ApplyWorldNotesEditsOptions = { chronicleOpen: false, pinned: '' };

const NOTES = [
  '## Персонажи',
  '### Ирина Волкова',
  '- Внешность: высокая, седая прядь.',
  '- Характер: упряма.',
  '### Олег',
  '- Внешность: хромает.',
  '',
  '## Скрытое',
  '- Ирина подозревает Олега.',
  '',
  '## Нити',
  '- Кто погасил маяк?',
  '',
].join('\n');

function edits(answer: string): WorldNotesEdit[] {
  const output = parseWorldNotesModelOutput(answer);
  if (output.kind !== 'edits') throw new Error(`Expected edits, got ${output.kind}.`);
  return output.edits;
}

function apply(text: string, answer: string, options: ApplyWorldNotesEditsOptions = CLOSED) {
  return applyWorldNotesEdits(text, edits(answer), options);
}

describe('applying world notes edits', () => {
  it('adds lines to a section and a new character, keeping every untouched line in place', () => {
    const result = apply(NOTES, 'ADD Нити\n- Что в запертом сундуке?\nADD Персонажи / Марта\n- Внешность: рыжая.');

    expect(result).toMatchObject({ applied: 2, issues: [] });
    expect(result.text).toBe(
      [
        '## Персонажи',
        '### Ирина Волкова',
        '- Внешность: высокая, седая прядь.',
        '- Характер: упряма.',
        '### Олег',
        '- Внешность: хромает.',
        '### Марта',
        '- Внешность: рыжая.',
        '',
        '## Скрытое',
        '- Ирина подозревает Олега.',
        '',
        '## Нити',
        '- Кто погасил маяк?',
        '- Что в запертом сундуке?',
        '',
      ].join('\n'),
    );
  });

  it('creates a missing section at the end, after a blank line', () => {
    expect(apply('## Персонажи\n### Олег\n- Хромает.', 'ADD Скрытое\n- Олег лжёт.').text).toBe(
      '## Персонажи\n### Олег\n- Хромает.\n\n## Скрытое\n- Олег лжёт.',
    );
    expect(apply('', 'SET Персонажи / Ингрид\n- Смотритель маяка.').text).toBe(
      '## Персонажи\n### Ингрид\n- Смотритель маяка.',
    );
  });

  it('replaces a whole character sheet and finds the character by the first word of its name', () => {
    const result = apply(NOTES, 'SET Персонажи / Ирина\n- Внешность: низкая.\n- Речь: шепчет.');

    expect(result.applied).toBe(1);
    expect(result.text).toContain('### Ирина Волкова\n- Внешность: низкая.\n- Речь: шепчет.\n### Олег');
  });

  it('replaces a line by its text or by a unique beginning, ignoring case, ё and list marks', () => {
    const result = apply(
      NOTES,
      'REPLACE Скрытое\nирина подозревает олега\n=> - Ирина знает, что маяк погасил Олег.\nREPLACE Персонажи / Олег\nВнешность => - Внешность: хромает, шрам на щеке.',
    );

    expect(result).toMatchObject({ applied: 2, issues: [] });
    expect(result.text).toContain('## Скрытое\n- Ирина знает, что маяк погасил Олег.\n');
    expect(result.text).toContain('### Олег\n- Внешность: хромает, шрам на щеке.\n');
  });

  it('removes lines and whole characters', () => {
    const result = apply(NOTES, 'REMOVE Нити\n- Кто погасил маяк?\nREMOVE Персонажи / Олег');

    expect(result).toMatchObject({ applied: 2, issues: [] });
    expect(result.text).not.toContain('Олег\n');
    expect(result.text).not.toContain('Кто погасил маяк');
    expect(result.text).toContain('- Характер: упряма.\n\n## Скрытое');
  });

  it('skips and reports what it cannot apply, applying the rest', () => {
    const result = apply(
      NOTES,
      [
        'REPLACE Скрытое',
        '- Такой строки нет => - Новая',
        'REMOVE Персонажи / Фёдор',
        'ADD Погода',
        '- Туман.',
        'REMOVE Нити',
        'SET Нити',
        'ADD Нити',
        '- Что в сундуке?',
      ].join('\n'),
    );

    expect(result.applied).toBe(1);
    expect(result.issues).toEqual([
      { kind: 'replace', reason: 'line-not-found' },
      { kind: 'remove', reason: 'missing-target' },
      { kind: 'add', reason: 'unknown-section' },
      { kind: 'remove', reason: 'whole-section-refused' },
      { kind: 'set', reason: 'empty-body' },
    ]);
    expect(result.text).toContain('- Кто погасил маяк?\n- Что в сундуке?');
  });

  it('skips a target that matches two characters or two lines', () => {
    const text = '## Персонажи\n### Анна Смит\n- А.\n### Анна Ли\n- Б.\n\n## Нити\n- Кто убил?\n- Кто украл?';
    const result = apply(text, 'SET Персонажи / Анна\n- В.\nREMOVE Нити\n- Кто');

    expect(result).toMatchObject({ applied: 0, text });
    expect(result.issues).toEqual([
      { kind: 'set', reason: 'ambiguous-target' },
      { kind: 'remove', reason: 'ambiguous-target' },
    ]);
  });

  it('adds nothing twice and never restates a pinned fact', () => {
    const result = applyWorldNotesEdits(
      NOTES,
      edits('ADD Нити\n- кто погасил маяк\n- Ирина — дочь капитана.\n- Что в сундуке?'),
      { chronicleOpen: false, pinned: 'Ирина — дочь капитана.\nИгрок — Вера.' },
    );

    expect(result.applied).toBe(1);
    expect(result.issues).toEqual([{ kind: 'add', reason: 'pinned-restated' }]);
    expect(result.text).toContain('- Кто погасил маяк?\n- Что в сундуке?\n');
  });

  it('writes the chronicle only while messages have dropped out of view, and says whether it did', () => {
    const answer = 'ADD Хроника\n- Ирина нашла ключ в первой главе.';

    expect(apply(NOTES, answer, CLOSED)).toMatchObject({
      applied: 0,
      chronicleWritten: false,
      issues: [{ kind: 'add', reason: 'chronicle-closed' }],
      text: NOTES,
    });
    const open = apply(NOTES, answer, OPEN);
    expect(open).toMatchObject({ applied: 1, chronicleWritten: true });
    expect(open.text.endsWith('## Нити\n- Кто погасил маяк?\n\n## Хроника\n- Ирина нашла ключ в первой главе.\n')).toBe(
      true,
    );
    expect(apply(open.text, 'REMOVE Хроника\n- Ирина нашла ключ в первой главе.', CLOSED)).toMatchObject({
      applied: 1,
      chronicleWritten: false,
    });
  });

  it('keeps hand-edited text it cannot place verbatim, and lets the model remove or rewrite it by name', () => {
    const handEdited = 'Место действия: маяк на скале.\r\nПогода: туман.\r\n\r\n## Мир\r\n- Магия запрещена.\r\n';
    const added = apply(handEdited, 'ADD Персонажи / Ингрид\n- Смотритель.');

    expect(added.text).toBe(`${handEdited.slice(0, -2)}\r\n\r\n## Персонажи\r\n### Ингрид\r\n- Смотритель.\r\n`);
    expect(apply(added.text, 'REMOVE Прочее\nREMOVE Мир').text).toBe('## Персонажи\r\n### Ингрид\r\n- Смотритель.\r\n');
    expect(apply(handEdited, 'SET Прочее\n- Маяк, туман.').text).toBe(
      '- Маяк, туман.\r\n\r\n## Мир\r\n- Магия запрещена.\r\n',
    );
  });

  it('finds sections a person renamed into English or decorated', () => {
    const result = apply('## **Characters:**\n### Ingrid\n- Keeper.', 'ADD Персонажи / Ingrid\n- Has an eye patch.');

    expect(result.text).toBe('## **Characters:**\n### Ingrid\n- Keeper.\n- Has an eye patch.');
  });

  it('refuses commands outside what a pass allows, and leaves the text untouched when nothing applied', () => {
    const result = applyWorldNotesEdits(NOTES, edits('ADD Нити\n- Новое\nSET Скрытое\n- Короче.'), {
      allowedBlockIds: new Set(['hidden']),
      allowedKinds: new Set(['set', 'remove']),
      chronicleOpen: true,
      pinned: '',
    });

    expect(result.issues).toEqual([{ kind: 'add', reason: 'kind-not-allowed' }]);
    expect(result.text).toContain('## Скрытое\n- Короче.\n');
    expect(
      applyWorldNotesEdits(NOTES, edits('SET Нити\n- Короче.'), {
        allowedBlockIds: new Set(['hidden']),
        chronicleOpen: true,
        pinned: '',
      }),
    ).toMatchObject({ applied: 0, issues: [{ kind: 'set', reason: 'outside-allowed-sections' }], text: NOTES });
  });

  it('counts a set that changes nothing as no change', () => {
    expect(apply(NOTES, 'SET Нити\n- Кто погасил маяк?')).toMatchObject({ applied: 0, issues: [], text: NOTES });
  });

  it('leaves no trace of a skipped command, not even the empty section it would have created', () => {
    const notes = '## Нити\n- Кто погасил маяк?';
    const result = applyWorldNotesEdits(
      notes,
      edits('ADD Хроника\n- Событие.\nADD Скрытое\n- Остров Сколл.\nADD Нити\n- Что в сундуке?'),
      { chronicleOpen: false, pinned: 'Остров Сколл.' },
    );

    expect(result).toMatchObject({
      applied: 1,
      chronicleWritten: false,
      issues: [
        { kind: 'add', reason: 'chronicle-closed' },
        { kind: 'add', reason: 'pinned-restated' },
      ],
      text: '## Нити\n- Кто погасил маяк?\n- Что в сундуке?',
    });
  });

  it('keeps Windows line endings when the notes do not end with a line break', () => {
    expect(apply('## Нити\r\n- Кто погасил маяк?', 'ADD Нити\n- Что в сундуке?').text).toBe(
      '## Нити\r\n- Кто погасил маяк?\r\n- Что в сундуке?',
    );
    expect(apply('## Нити\r\n- Кто погасил маяк?', 'ADD Скрытое\n- Олег лжёт.').text).toBe(
      '## Нити\r\n- Кто погасил маяк?\r\n\r\n## Скрытое\r\n- Олег лжёт.',
    );
  });

  it('replaces a line that itself contains an arrow, written as the instruction shows', () => {
    const notes = '## Скрытое\n- Ингрид → не доверяет Вере\n- Олаф прячет ключ';

    expect(apply(notes, 'REPLACE Скрытое\n- Ингрид → не доверяет Вере\n=> - Ингрид → доверяет Вере')).toMatchObject({
      applied: 1,
      issues: [],
      text: '## Скрытое\n- Ингрид → доверяет Вере\n- Олаф прячет ключ',
    });
    expect(apply(notes, 'REPLACE Скрытое\n- Ингрид → не доверяет Вере => - Ингрид → доверяет Вере').text).toBe(
      '## Скрытое\n- Ингрид → доверяет Вере\n- Олаф прячет ключ',
    );
  });
});
