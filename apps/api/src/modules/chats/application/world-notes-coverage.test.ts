import { describe, expect, it } from 'vitest';

import { type ChatWorldNotesRecord, createDefaultChatWorldNotes } from './chat-records.js';
import {
  isWorldNotesBehindTranscript,
  isWorldNotesCoverageConsistent,
  reconcileWorldNotesWithTranscript,
  worldNotesCoverageOf,
  worldNotesMessageHash,
} from './world-notes-coverage.js';

const OPENING = { content: 'Картинка: маяк в тумане 🌫️', role: 'user' } as const;
const FIRST_REPLY = { content: 'Смотритель маяка — Ингрид, седая и упрямая.', role: 'assistant' } as const;
const SECOND_QUESTION = { content: 'Я стучу в дверь.', role: 'user' } as const;
const SECOND_REPLY = { content: 'Ингрид открывает: у неё повязка на глазу.', role: 'assistant' } as const;
const REGENERATED_REPLY = { content: 'Дверь открывает мальчик Тим.', role: 'assistant' } as const;
const UPDATED_AT = '2026-12-03T10:00:00.000Z';

interface TestMessage {
  readonly content: string;
  readonly role: 'assistant' | 'user';
}

function notesCovering(messages: readonly TestMessage[], text: string): ChatWorldNotesRecord {
  return { ...createDefaultChatWorldNotes(), coverage: worldNotesCoverageOf(messages), enabled: true, text };
}

describe('world notes coverage', () => {
  it('hashes a message by its role and its text, so the same words from another role differ', () => {
    expect(worldNotesMessageHash(FIRST_REPLY)).toMatch(/^[0-9a-f]{16}$/u);
    expect(worldNotesMessageHash(FIRST_REPLY)).not.toBe(worldNotesMessageHash({ ...FIRST_REPLY, role: 'user' }));
  });

  it('records how many messages the notes saw and the last of them', () => {
    expect(worldNotesCoverageOf([OPENING, FIRST_REPLY])).toEqual({
      lastMessageHash: worldNotesMessageHash(FIRST_REPLY),
      messageCount: 2,
    });
    expect(worldNotesCoverageOf([])).toEqual({ lastMessageHash: '', messageCount: 0 });
  });

  it('treats coverage as consistent only while the last covered message is still in place', () => {
    const coverage = worldNotesCoverageOf([OPENING, FIRST_REPLY]);

    expect(isWorldNotesCoverageConsistent(coverage, [OPENING, FIRST_REPLY, SECOND_QUESTION])).toBe(true);
    expect(isWorldNotesCoverageConsistent(coverage, [OPENING])).toBe(false);
    expect(isWorldNotesCoverageConsistent(coverage, [OPENING, REGENERATED_REPLY])).toBe(false);
    expect(isWorldNotesCoverageConsistent(null, [])).toBe(true);
  });

  it('calls enabled notes behind once a reply arrives that they have not seen', () => {
    const notes = notesCovering([OPENING, FIRST_REPLY], 'Ингрид — смотритель.');

    expect(isWorldNotesBehindTranscript(notes, [OPENING, FIRST_REPLY])).toBe(false);
    expect(isWorldNotesBehindTranscript(notes, [OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY])).toBe(true);
    expect(isWorldNotesBehindTranscript(notes, [OPENING, REGENERATED_REPLY])).toBe(true);
    expect(isWorldNotesBehindTranscript({ ...notes, enabled: false }, [OPENING, REGENERATED_REPLY])).toBe(false);
    expect(isWorldNotesBehindTranscript({ ...createDefaultChatWorldNotes(), enabled: true }, [OPENING])).toBe(false);
  });

  it('rolls model notes back to the version before a reply that was removed', () => {
    const before = notesCovering([OPENING, FIRST_REPLY], 'Ингрид — смотритель.');
    const after: ChatWorldNotesRecord = {
      ...before,
      coverage: worldNotesCoverageOf([OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY]),
      previous: { coverage: before.coverage, text: before.text },
      revision: 4,
      text: 'Ингрид — смотритель, повязка на глазу.',
      updatedBy: 'model',
    };

    expect(reconcileWorldNotesWithTranscript(after, [OPENING, FIRST_REPLY, SECOND_QUESTION], UPDATED_AT)).toEqual({
      ...after,
      coverage: before.coverage,
      previous: null,
      revision: 5,
      text: 'Ингрид — смотритель.',
      updatedAt: UPDATED_AT,
    });
  });

  it('keeps notes a user edited, notes that still match, and notes with no earlier version', () => {
    const covered = notesCovering([OPENING, FIRST_REPLY], 'Ингрид — смотритель.');
    const modelNotes: ChatWorldNotesRecord = {
      ...covered,
      previous: { coverage: null, text: '' },
      updatedBy: 'model',
    };
    const regenerated = [OPENING, REGENERATED_REPLY];

    expect(reconcileWorldNotesWithTranscript({ ...modelNotes, updatedBy: 'user' }, regenerated, UPDATED_AT)).toEqual({
      ...modelNotes,
      updatedBy: 'user',
    });
    expect(reconcileWorldNotesWithTranscript(modelNotes, [OPENING, FIRST_REPLY], UPDATED_AT)).toBe(modelNotes);
    expect(reconcileWorldNotesWithTranscript({ ...modelNotes, previous: null }, regenerated, UPDATED_AT)).toEqual({
      ...modelNotes,
      previous: null,
    });
  });

  it('does not roll back past a version that the shortened transcript no longer matches either', () => {
    const modelNotes: ChatWorldNotesRecord = {
      ...notesCovering([OPENING, FIRST_REPLY, SECOND_QUESTION, SECOND_REPLY], 'полные заметки'),
      previous: { coverage: worldNotesCoverageOf([OPENING, FIRST_REPLY]), text: 'ранние заметки' },
      updatedBy: 'model',
    };

    expect(reconcileWorldNotesWithTranscript(modelNotes, [OPENING], UPDATED_AT)).toBe(modelNotes);
  });
});
