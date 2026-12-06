import { describe, expect, it } from 'vitest';

import { resolveWorldNotesModelEdits } from './resolve-world-notes-model-edits.js';

const NOTES = '## Персонажи\n### Ингрид\n- Смотритель.\n\n## Нити\n- Кто погасил маяк?';
const INPUT = { chronicleOpen: false, currentText: NOTES, pinned: '' };

describe('resolving the model answer into world notes', () => {
  it('returns the edited notes', () => {
    expect(resolveWorldNotesModelEdits('ADD Нити\n- Что в сундуке?', INPUT)).toEqual({
      chronicleWritten: false,
      issues: [],
      kind: 'resolved',
      text: `${NOTES}\n- Что в сундуке?`,
    });
  });

  it('keeps the notes when the model has nothing new', () => {
    expect(resolveWorldNotesModelEdits('NO_CHANGES', INPUT)).toMatchObject({ kind: 'resolved', text: null });
  });

  it('refuses an answer that would leave nothing but headings', () => {
    const outcome = resolveWorldNotesModelEdits('REMOVE Персонажи / Ингрид\nREMOVE Нити\n- Кто погасил маяк?', INPUT);

    expect(outcome.kind).toBe('refused');
    expect(outcome.kind === 'refused' && outcome.error.message).toContain('Модель удалила все заметки');
  });

  it('refuses an answer with commands of which none applied', () => {
    const outcome = resolveWorldNotesModelEdits('REMOVE Нити\n- Такой строки нет.', INPUT);

    expect(outcome).toMatchObject({ issues: [{ kind: 'remove', reason: 'line-not-found' }], kind: 'refused' });
  });
});
