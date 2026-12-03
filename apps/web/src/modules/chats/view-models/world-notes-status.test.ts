import { describe, expect, it } from 'vitest';

import { disabledWorldNotes } from '../../../test-support/world-notes-fixture';
import { worldNotesStatusText } from './world-notes-status';

describe('worldNotesStatusText', () => {
  it('says the notes are off before anything else', () => {
    expect(worldNotesStatusText({ ...disabledWorldNotes(), text: 'Старые заметки', updatedBy: 'model' })).toBe(
      'Выключены — модель не ведёт заметки в этом чате.',
    );
  });

  it('promises the first notes after the first reply while nobody has written them', () => {
    expect(worldNotesStatusText({ ...disabledWorldNotes(), enabled: true })).toBe(
      'Пока пусто — модель запишет мир после первого ответа.',
    );
  });

  it('names who changed the notes last, with the time when it is readable', () => {
    const notes = { ...disabledWorldNotes(), enabled: true, updatedAt: '2026-12-02T10:00:00.000Z' };

    expect(worldNotesStatusText({ ...notes, updatedBy: 'model' })).toMatch(/^Обновлены моделью · /);
    expect(worldNotesStatusText({ ...notes, updatedBy: 'user' })).toMatch(/^Изменены вами · /);
    expect(worldNotesStatusText({ ...notes, updatedAt: 'не дата', updatedBy: 'user' })).toBe('Изменены вами');
  });
});
