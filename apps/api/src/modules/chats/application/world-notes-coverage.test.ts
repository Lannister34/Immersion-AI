import { describe, expect, it } from 'vitest';

import { type ChatWorldNotesRecord, createDefaultChatWorldNotes } from '../domain/chat-records.js';
import {
  isWorldNotesBehindTranscript,
  isWorldNotesCoverageConsistent,
  worldNotesCoverageOf,
  worldNotesMessageHash,
} from './world-notes-coverage.js';

const OPENING = { content: 'Картинка: маяк в тумане 🌫️', role: 'user' } as const;
const FIRST_REPLY = { content: 'Смотритель маяка — Ингрид, седая и упрямая.', role: 'assistant' } as const;
const SECOND_QUESTION = { content: 'Я стучу в дверь.', role: 'user' } as const;
const SECOND_REPLY = { content: 'Ингрид открывает: у неё повязка на глазу.', role: 'assistant' } as const;
const REGENERATED_REPLY = { content: 'Дверь открывает мальчик Тим.', role: 'assistant' } as const;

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
});
