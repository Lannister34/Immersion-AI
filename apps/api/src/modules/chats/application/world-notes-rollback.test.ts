import { describe, expect, it } from 'vitest';

import { type ChatWorldNotesRecord, createDefaultChatWorldNotes } from '../domain/chat-records.js';
import { isWorldNotesBehindTranscript, worldNotesCoverageOf } from './world-notes-coverage.js';
import { recordWorldNotesSnapshot } from './world-notes-history.js';
import { reconcileWorldNotesWithTranscript } from './world-notes-rollback.js';

interface TestMessage {
  readonly content: string;
  readonly role: 'assistant' | 'user';
}

const TRANSCRIPT = [
  { content: 'Картинка: маяк в тумане 🌫️', role: 'user' },
  { content: 'Смотритель маяка — Ингрид.', role: 'assistant' },
  { content: 'Я стучу в дверь.', role: 'user' },
  { content: 'У Ингрид повязка на глазу.', role: 'assistant' },
  { content: 'Я спрашиваю про корабль.', role: 'user' },
  { content: 'Корабль «Сельма» разбился в шторм.', role: 'assistant' },
  { content: 'Я поднимаюсь наверх.', role: 'user' },
  { content: 'Наверху живёт кот Бруно.', role: 'assistant' },
] as const satisfies readonly TestMessage[];
const WRITTEN_AT = '2026-12-06T10:00:00.000Z';

function notesText(messageCount: number): string {
  return `Заметки после ${messageCount} сообщений`;
}

function modelNotesThrough(messageCount: number): ChatWorldNotesRecord {
  let notes: ChatWorldNotesRecord = { ...createDefaultChatWorldNotes(), enabled: true, pinned: 'Игрок — Вера.' };
  for (let count = 2; count <= messageCount; count += 2) {
    const coverage = worldNotesCoverageOf(TRANSCRIPT.slice(0, count));
    notes = {
      ...recordWorldNotesSnapshot(notes, {
        anchor: coverage,
        chronicle: { from: 0, to: 0 },
        coverage,
        text: notesText(count),
        updatedAt: WRITTEN_AT,
        updatedBy: 'model',
      }),
      revision: notes.revision + 1,
    };
  }
  return notes;
}

function historyTexts(notes: ChatWorldNotesRecord): string[] {
  return notes.history.map((snapshot) => snapshot.text);
}

function withoutMessage(index: number): TestMessage[] {
  return TRANSCRIPT.filter((_, position) => position !== index - 1);
}

function withMessage(index: number, content: string): TestMessage[] {
  return TRANSCRIPT.map((message, position) => (position === index - 1 ? { ...message, content } : message));
}

describe('world notes following the transcript', () => {
  it('rolls back over several updates to the newest version the shortened transcript still holds', () => {
    const notes = modelNotesThrough(8);

    const reconciled = reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 5));

    expect(reconciled).toMatchObject({
      anchor: worldNotesCoverageOf(TRANSCRIPT.slice(0, 4)),
      coverage: worldNotesCoverageOf(TRANSCRIPT.slice(0, 4)),
      enabled: true,
      pinned: 'Игрок — Вера.',
      revision: notes.revision + 1,
      text: notesText(4),
      updatedAt: WRITTEN_AT,
      updatedBy: 'model',
    });
    expect(historyTexts(reconciled)).toEqual([notesText(2)]);
    expect(isWorldNotesBehindTranscript(reconciled, TRANSCRIPT.slice(0, 5))).toBe(true);
  });

  it('empties the notes when the transcript is cut before their first update', () => {
    const notes = modelNotesThrough(8);

    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 1))).toEqual({
      ...notes,
      anchor: null,
      coverage: null,
      history: [],
      revision: notes.revision + 1,
      text: '',
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('returns the same notes when the transcript still holds everything they were written from', () => {
    const notes = modelNotesThrough(6);

    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT)).toBe(notes);
    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 6))).toBe(notes);
  });

  it('rolls back one step when the last covered reply is deleted, edited or regenerated', () => {
    const notes = modelNotesThrough(8);

    for (const reconciled of [
      reconcileWorldNotesWithTranscript(notes, withoutMessage(8), { kind: 'deleted', messageIndex: 8 }),
      reconcileWorldNotesWithTranscript(notes, withMessage(8, 'Наверху никого нет.')),
      reconcileWorldNotesWithTranscript(notes, [
        ...TRANSCRIPT.slice(0, 7),
        { content: 'Другой ответ', role: 'assistant' },
      ]),
    ]) {
      expect(reconciled.text).toBe(notesText(6));
      expect(historyTexts(reconciled)).toEqual([notesText(2), notesText(4)]);
    }
  });

  it('keeps the notes when an earlier message is deleted, moving every later anchor down by one', () => {
    const notes = modelNotesThrough(8);
    const shortened = withoutMessage(3);

    const reconciled = reconcileWorldNotesWithTranscript(notes, shortened, { kind: 'deleted', messageIndex: 3 });

    expect(reconciled).toMatchObject({
      anchor: worldNotesCoverageOf(shortened),
      coverage: worldNotesCoverageOf(shortened),
      revision: notes.revision,
      text: notesText(8),
    });
    expect(reconciled.history.map((snapshot) => snapshot.anchor?.messageCount)).toEqual([2, 3, 5]);
    expect(reconcileWorldNotesWithTranscript(reconciled, shortened.slice(0, 4)).text).toBe(notesText(4));
  });

  it('drops a deleted message that anchored a version, without a shift landing on the message after it', () => {
    const notes = modelNotesThrough(8);
    const shortened = withoutMessage(4);

    const reconciled = reconcileWorldNotesWithTranscript(notes, shortened, { kind: 'deleted', messageIndex: 4 });

    expect(reconciled.text).toBe(notesText(8));
    expect(historyTexts(reconciled)).toEqual([notesText(2), notesText(6)]);
  });

  it('keeps the notes when an early message is edited, and never rolls back to the version that message anchored', () => {
    const notes = modelNotesThrough(8);
    const edited = withMessage(4, 'У Ингрид нет повязки.');

    const reconciled = reconcileWorldNotesWithTranscript(notes, edited);

    expect(reconciled).toMatchObject({ revision: notes.revision, text: notesText(8) });
    expect(historyTexts(reconciled)).toEqual([notesText(2), notesText(6)]);
    expect(reconcileWorldNotesWithTranscript(reconciled, edited.slice(0, 5)).text).toBe(notesText(2));
  });

  it('keeps the notes anchored to a continued reply, and calls them behind until the model reads the rest', () => {
    const notes = modelNotesThrough(8);
    const continued = withMessage(8, `${TRANSCRIPT[7].content} Он рыжий.`);

    const reconciled = reconcileWorldNotesWithTranscript(notes, continued, {
      kind: 'extended',
      messageIndex: 8,
      previous: TRANSCRIPT[7],
    });

    expect(reconciled).toMatchObject({
      anchor: worldNotesCoverageOf(continued),
      coverage: notes.coverage,
      text: notesText(8),
    });
    expect(isWorldNotesBehindTranscript(reconciled, continued)).toBe(true);
    expect(
      reconcileWorldNotesWithTranscript(reconciled, continued.slice(1), { kind: 'deleted', messageIndex: 1 }).text,
    ).toBe(notesText(8));
  });

  it('discards a user edit made after the cut point, back to the model version it edited', () => {
    const modelNotes = modelNotesThrough(6);
    const edited = {
      ...recordWorldNotesSnapshot(modelNotes, {
        anchor: worldNotesCoverageOf(TRANSCRIPT.slice(0, 7)),
        chronicle: modelNotes.chronicle,
        coverage: modelNotes.coverage,
        text: 'Правка игрока',
        updatedAt: WRITTEN_AT,
        updatedBy: 'user',
      }),
      revision: modelNotes.revision + 1,
    };

    const reconciled = reconcileWorldNotesWithTranscript(edited, TRANSCRIPT.slice(0, 6));

    expect(reconciled).toMatchObject({ revision: edited.revision + 1, text: notesText(6), updatedBy: 'model' });
    expect(reconcileWorldNotesWithTranscript(edited, TRANSCRIPT.slice(0, 7))).toBe(edited);
  });

  it('never rolls back notes written before the first message', () => {
    const notes: ChatWorldNotesRecord = {
      ...createDefaultChatWorldNotes(),
      anchor: worldNotesCoverageOf([]),
      enabled: true,
      revision: 1,
      text: 'Мир: остров Сколл.',
      updatedAt: WRITTEN_AT,
      updatedBy: 'user',
    };

    expect(reconcileWorldNotesWithTranscript(notes, [])).toBe(notes);
    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 1))).toBe(notes);
  });
});

describe('the world notes chronicle range following the transcript', () => {
  function chronicledNotesThrough(messageCount: number): ChatWorldNotesRecord {
    let notes: ChatWorldNotesRecord = { ...createDefaultChatWorldNotes(), enabled: true };
    for (let count = 2; count <= messageCount; count += 2) {
      const coverage = worldNotesCoverageOf(TRANSCRIPT.slice(0, count));
      notes = {
        ...recordWorldNotesSnapshot(notes, {
          anchor: coverage,
          chronicle: count === 2 ? { from: 0, to: 0 } : { from: 1, to: count - 2 },
          coverage,
          text: notesText(count),
          updatedAt: WRITTEN_AT,
          updatedBy: 'model',
        }),
        revision: notes.revision + 1,
      };
    }
    return notes;
  }

  it('moves down when a chronicled message is deleted, and stays when a later one is', () => {
    const notes = chronicledNotesThrough(8);

    const earlyDelete = reconcileWorldNotesWithTranscript(notes, withoutMessage(3), {
      kind: 'deleted',
      messageIndex: 3,
    });
    const lateDelete = reconcileWorldNotesWithTranscript(notes, withoutMessage(7), {
      kind: 'deleted',
      messageIndex: 7,
    });

    const firstDelete = reconcileWorldNotesWithTranscript(notes, withoutMessage(1), {
      kind: 'deleted',
      messageIndex: 1,
    });

    expect(earlyDelete).toMatchObject({ chronicle: { from: 1, to: 5 }, text: notesText(8) });
    expect(earlyDelete.history.map((snapshot) => snapshot.chronicle)).toEqual([
      { from: 0, to: 0 },
      { from: 1, to: 2 },
      { from: 1, to: 3 },
    ]);
    expect(lateDelete).toMatchObject({ chronicle: { from: 1, to: 6 }, text: notesText(8) });
    expect(firstDelete.chronicle).toEqual({ from: 0, to: 5 });
  });

  it('rolls back to the range of the restored version when the transcript is cut below it', () => {
    const notes = chronicledNotesThrough(8);

    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 5))).toMatchObject({
      chronicle: { from: 1, to: 2 },
      text: notesText(4),
    });
    expect(reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, 1))).toMatchObject({
      chronicle: { from: 0, to: 0 },
      text: '',
    });
  });

  it('never leaves the range past the anchor of the version it belongs to', () => {
    const notes = chronicledNotesThrough(8);

    for (let length = 0; length <= TRANSCRIPT.length; length += 1) {
      const reconciled = reconcileWorldNotesWithTranscript(notes, TRANSCRIPT.slice(0, length));
      const { from, to } = reconciled.chronicle ?? { from: 0, to: 0 };
      expect(from).toBeLessThanOrEqual(to);
      expect(to).toBeLessThanOrEqual(reconciled.anchor?.messageCount ?? 0);
    }
  });
});
