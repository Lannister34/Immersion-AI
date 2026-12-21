import { describe, expect, it } from 'vitest';

import {
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
  type WorldNotesSnapshotRecord,
} from '../domain/chat-records.js';
import { worldNotesCoverageOf } from './world-notes-coverage.js';
import {
  boundWorldNotesHistory,
  recordWorldNotesSnapshot,
  sameWorldNotesAnchor,
  WORLD_NOTES_HISTORY_MAX_SNAPSHOTS,
  WORLD_NOTES_HISTORY_MAX_TEXT_LENGTH,
} from './world-notes-history.js';

const WRITTEN_AT = '2026-12-06T10:00:00.000Z';
const OPENING = { content: 'Картинка: маяк 🌫️', role: 'user' } as const;
const REPLY = { content: 'Смотритель — Ингрид.', role: 'assistant' } as const;

function snapshot(messageCount: number, text: string): WorldNotesSnapshotRecord {
  const anchor = { lastMessageHash: `hash-${messageCount}`, messageCount };
  return { anchor, chronicle: { from: 0, to: 0 }, coverage: anchor, text, updatedAt: WRITTEN_AT, updatedBy: 'model' };
}

function writtenNotes(): ChatWorldNotesRecord {
  return { ...createDefaultChatWorldNotes(), ...snapshot(2, 'Ингрид — смотритель.'), enabled: true, revision: 1 };
}

describe('world notes history', () => {
  it('treats no anchor and an anchor before the first message as the same point', () => {
    expect(sameWorldNotesAnchor(null, worldNotesCoverageOf([]))).toBe(true);
    expect(sameWorldNotesAnchor(null, worldNotesCoverageOf([OPENING]))).toBe(false);
    expect(sameWorldNotesAnchor(worldNotesCoverageOf([OPENING, REPLY]), worldNotesCoverageOf([OPENING, REPLY]))).toBe(
      true,
    );
    expect(sameWorldNotesAnchor(worldNotesCoverageOf([REPLY]), worldNotesCoverageOf([OPENING]))).toBe(false);
  });

  it('keeps the replaced version when a write moves to a later transcript point', () => {
    const notes = writtenNotes();

    const next = recordWorldNotesSnapshot(notes, snapshot(4, 'Ингрид в повязке.'));

    expect(next).toMatchObject({ anchor: { messageCount: 4 }, revision: 1, text: 'Ингрид в повязке.' });
    expect(next.history).toEqual([snapshot(2, 'Ингрид — смотритель.')]);
  });

  it('replaces the version at the same transcript point, and keeps only versions with an author or a text', () => {
    const empty = { ...createDefaultChatWorldNotes(), enabled: true };
    const handWritten = { ...empty, text: 'Заметки, вписанные в файл вручную' };

    expect(recordWorldNotesSnapshot(writtenNotes(), snapshot(2, 'Правка')).history).toEqual([]);
    expect(recordWorldNotesSnapshot(empty, snapshot(2, 'Первые заметки')).history).toEqual([]);
    expect(recordWorldNotesSnapshot(handWritten, snapshot(2, 'Первые заметки')).history).toEqual([
      {
        anchor: null,
        chronicle: { from: 0, to: 0 },
        coverage: null,
        text: handWritten.text,
        updatedAt: null,
        updatedBy: null,
      },
    ]);
  });

  it('keeps the newest snapshots up to the count cap', () => {
    const history = Array.from({ length: WORLD_NOTES_HISTORY_MAX_SNAPSHOTS + 5 }, (_, index) =>
      snapshot(index + 1, 'Одни и те же заметки'),
    );

    const bounded = boundWorldNotesHistory(history);

    expect(bounded).toHaveLength(WORLD_NOTES_HISTORY_MAX_SNAPSHOTS);
    expect(bounded[0]?.anchor?.messageCount).toBe(6);
    expect(bounded.at(-1)).toBe(history.at(-1));
  });

  it('counts each distinct text once against the text cap and drops the oldest versions past it', () => {
    const third = WORLD_NOTES_HISTORY_MAX_TEXT_LENGTH / 3;
    const history = [
      snapshot(2, 'А'.repeat(third)),
      snapshot(4, 'Б'.repeat(third)),
      snapshot(6, 'В'.repeat(third)),
      snapshot(8, 'В'.repeat(third)),
      snapshot(10, 'Г'.repeat(third)),
    ];

    expect(boundWorldNotesHistory(history)).toEqual(history.slice(1));
    expect(boundWorldNotesHistory(history.slice(1))).toEqual(history.slice(1));
  });
});
