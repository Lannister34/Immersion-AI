import { WORLD_NOTES_PINNED_MAX_LENGTH, WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { describe, expect, it, vi } from 'vitest';

import { type ChatWorldNotesRecord, createDefaultChatWorldNotes } from '../application/chat-records.js';
import { parseStoredWorldNotes, serializeWorldNotes } from './stored-world-notes.js';

const NOTES_AT_CAP: ChatWorldNotesRecord = {
  coverage: { lastMessageHash: '0123456789abcdef', messageCount: 4 },
  enabled: true,
  pinned: 'П'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH),
  previous: { coverage: null, text: 'Раньше: туман 🌫️' },
  revision: 7,
  text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
  updatedAt: '2026-12-03T10:00:00.000Z',
  updatedBy: 'model',
};

describe('stored world notes', () => {
  it('round-trips notes at their size caps, with text outside ASCII', () => {
    const onMalformed = vi.fn();

    expect(parseStoredWorldNotes(JSON.parse(JSON.stringify(serializeWorldNotes(NOTES_AT_CAP))), onMalformed)).toEqual(
      NOTES_AT_CAP,
    );
    expect(onMalformed).not.toHaveBeenCalled();
  });

  it('reads a chat without notes as disabled and empty, without a warning', () => {
    const onMalformed = vi.fn();

    expect(parseStoredWorldNotes(undefined, onMalformed)).toEqual(createDefaultChatWorldNotes());
    expect(parseStoredWorldNotes(null, onMalformed)).toEqual(createDefaultChatWorldNotes());
    expect(onMalformed).not.toHaveBeenCalled();
  });

  it.each([
    ['text one character over the cap', { ...serializeWorldNotes(NOTES_AT_CAP), text: 'Ж'.repeat(6_001) }],
    ['a pinned part over its cap', { ...serializeWorldNotes(NOTES_AT_CAP), pinned: 'П'.repeat(2_001) }],
    ['a negative revision', { ...serializeWorldNotes(NOTES_AT_CAP), revision: -1 }],
    ['an unknown author', { ...serializeWorldNotes(NOTES_AT_CAP), updated_by: 'robot' }],
    ['a string instead of an object', 'заметки'],
    ['an array', []],
  ])('reads notes with %s as disabled and empty, and reports them', (_name, stored) => {
    const onMalformed = vi.fn();

    expect(parseStoredWorldNotes(stored, onMalformed)).toEqual(createDefaultChatWorldNotes());
    expect(onMalformed).toHaveBeenCalledOnce();
  });

  it('fills fields a hand-written block leaves out', () => {
    expect(parseStoredWorldNotes({ enabled: true, revision: 0, text: 'Остров Сколл.' }, vi.fn())).toEqual({
      ...createDefaultChatWorldNotes(),
      enabled: true,
      text: 'Остров Сколл.',
    });
  });

  it('keeps fields it does not know out of the record', () => {
    const parsed = parseStoredWorldNotes({ ...serializeWorldNotes(NOTES_AT_CAP), future_field: 1 }, vi.fn());

    expect(parsed).toEqual(NOTES_AT_CAP);
  });
});
