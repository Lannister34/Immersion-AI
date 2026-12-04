import type { ChatWorldNotesDto } from '@immersion/contracts/chats';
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

  it('puts a running update or the reason of a failed one before who wrote the notes', () => {
    const notes: ChatWorldNotesDto = {
      ...disabledWorldNotes(),
      enabled: true,
      updatedAt: '2026-12-02T10:00:00.000Z',
      updatedBy: 'model',
    };
    const update = { chatId: 'gavan', error: null, finishedAt: null };

    expect(worldNotesStatusText(notes, { ...update, state: 'queued' })).toBe('Модель обновляет заметки…');
    expect(worldNotesStatusText(notes, { ...update, state: 'running' })).toBe('Модель обновляет заметки…');
    expect(worldNotesStatusText(notes, { ...update, error: 'Провайдер недоступен.', state: 'failed' })).toBe(
      'Не удалось обновить: Провайдер недоступен.',
    );
    expect(worldNotesStatusText(notes, { ...update, state: 'idle' })).toMatch(/^Обновлены моделью · /);
    expect(worldNotesStatusText({ ...notes, enabled: false }, { ...update, state: 'running' })).toBe(
      'Выключены — модель не ведёт заметки в этом чате.',
    );
  });

  it('names who changed the notes last, with the time when it is readable', () => {
    const notes = { ...disabledWorldNotes(), enabled: true, updatedAt: '2026-12-02T10:00:00.000Z' };

    expect(worldNotesStatusText({ ...notes, updatedBy: 'model' })).toMatch(/^Обновлены моделью · /);
    expect(worldNotesStatusText({ ...notes, updatedBy: 'user' })).toMatch(/^Изменены вами · /);
    expect(worldNotesStatusText({ ...notes, updatedAt: 'не дата', updatedBy: 'user' })).toBe('Изменены вами');
  });
});
