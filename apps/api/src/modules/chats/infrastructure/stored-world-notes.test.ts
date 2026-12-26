import { WORLD_NOTES_PINNED_MAX_LENGTH, WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';
import { describe, expect, it, vi } from 'vitest';
import { worldNotesCoverageOf } from '../application/world-notes-coverage.js';
import { WORLD_NOTES_HISTORY_MAX_SNAPSHOTS } from '../application/world-notes-history.js';
import {
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
  type WorldNotesSnapshotRecord,
} from '../domain/chat-records.js';
import { parseStoredWorldNotes, serializeWorldNotes } from './stored-world-notes.js';
import { StoredWorldNotesHistorySchema } from './stored-world-notes-schema.js';

const EARLY = { lastMessageHash: 'fedcba9876543210', messageCount: 2 };
const LATE = { lastMessageHash: '0123456789abcdef', messageCount: 4 };
const EARLY_TEXT = 'Раньше: туман 🌫️';

const EARLY_SNAPSHOT: WorldNotesSnapshotRecord = {
  anchor: EARLY,
  chronicle: { from: 0, to: 0 },
  coverage: EARLY,
  text: EARLY_TEXT,
  updatedAt: '2026-12-03T09:00:00.000Z',
  updatedBy: 'model',
};

const NOTES_AT_CAP: ChatWorldNotesRecord = {
  anchor: { lastMessageHash: 'aaaaaaaaaaaaaaaa', messageCount: 5 },
  chronicle: { from: 1, to: 3 },
  coverage: LATE,
  enabled: true,
  history: [
    EARLY_SNAPSHOT,
    {
      anchor: LATE,
      chronicle: { from: 0, to: 2 },
      coverage: LATE,
      text: EARLY_TEXT,
      updatedAt: '2026-12-03T09:00:00.000Z',
      updatedBy: 'model',
    },
    {
      anchor: LATE,
      chronicle: null,
      coverage: EARLY,
      text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
      updatedAt: null,
      updatedBy: 'user',
    },
  ],
  pinned: 'П'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH),
  revision: 7,
  text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
  updatedAt: '2026-12-03T10:00:00.000Z',
  updatedBy: 'model',
};

describe('stored world notes', () => {
  it('round-trips notes at their size caps, with text outside ASCII', () => {
    const onMalformed = vi.fn();

    expect(
      parseStoredWorldNotes(JSON.parse(JSON.stringify(serializeWorldNotes(NOTES_AT_CAP))), { onMalformed }),
    ).toEqual(NOTES_AT_CAP);
    expect(onMalformed).not.toHaveBeenCalled();
  });

  it('reads a chat without notes as disabled and empty, without a warning', () => {
    const onMalformed = vi.fn();

    expect(parseStoredWorldNotes(undefined, { onMalformed })).toEqual(createDefaultChatWorldNotes());
    expect(parseStoredWorldNotes(null, { onMalformed })).toEqual(createDefaultChatWorldNotes());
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

    expect(parseStoredWorldNotes(stored, { onMalformed })).toEqual(createDefaultChatWorldNotes());
    expect(onMalformed).toHaveBeenCalledOnce();
  });

  it('fills fields a hand-written block leaves out', () => {
    expect(
      parseStoredWorldNotes({ enabled: true, revision: 0, text: 'Остров Сколл.' }, { onMalformed: vi.fn() }),
    ).toEqual({
      ...createDefaultChatWorldNotes(),
      chronicle: null,
      enabled: true,
      text: 'Остров Сколл.',
    });
  });

  it('starts the chronicle of empty notes stored before it at the first message, and of written ones nowhere yet', () => {
    const listeners = { onMalformed: vi.fn() };

    function chronicleOf(stored: Record<string, unknown>) {
      return parseStoredWorldNotes({ enabled: true, revision: 2, ...stored }, listeners).chronicle;
    }

    expect(chronicleOf({ text: '' })).toEqual({ from: 0, to: 0 });
    expect(chronicleOf({ text: 'Старые' })).toBeNull();
    expect(chronicleOf({ chronicle: { from: 2, to: 7 }, text: 'Новые' })).toEqual({ from: 2, to: 7 });
  });

  it('reads a damaged chronicle range as unknown and reports it, instead of refusing the notes', () => {
    const listeners = { onDamagedChronicle: vi.fn(), onMalformed: vi.fn() };

    for (const chronicle of [{ from: 5, to: 2 }, { from: -1, to: 2 }, 7, 'x']) {
      expect(parseStoredWorldNotes({ chronicle, enabled: true, revision: 2, text: 'Новые' }, listeners)).toMatchObject({
        chronicle: null,
        text: 'Новые',
      });
    }
    expect(listeners.onDamagedChronicle).toHaveBeenCalledTimes(4);
    expect(listeners.onDamagedChronicle).toHaveBeenCalledWith(1);
    expect(listeners.onMalformed).not.toHaveBeenCalled();

    const stored = serializeWorldNotes(NOTES_AT_CAP);
    const history = StoredWorldNotesHistorySchema.parse(stored.history);
    const damagedHistory = {
      ...stored,
      history: {
        ...history,
        snapshots: history.snapshots.map((snapshot, index) =>
          index === 0 ? Object.assign({}, snapshot, { chronicle: { from: 3 } }) : snapshot,
        ),
      },
    };
    const parsed = parseStoredWorldNotes(damagedHistory, listeners);

    expect(parsed.history[0]?.chronicle).toBeNull();
    expect(parsed.chronicle).toEqual(NOTES_AT_CAP.chronicle);
    expect(listeners.onDamagedChronicle).toHaveBeenLastCalledWith(1);
  });

  it('reads valid stored chronicle ranges without a report', () => {
    const listeners = { onDamagedChronicle: vi.fn(), onMalformed: vi.fn() };

    parseStoredWorldNotes(serializeWorldNotes(NOTES_AT_CAP), listeners);
    parseStoredWorldNotes({ chronicle: null, enabled: true, revision: 2, text: 'Новые' }, listeners);

    expect(listeners.onDamagedChronicle).not.toHaveBeenCalled();
  });

  it('keeps fields it does not know out of the record', () => {
    const parsed = parseStoredWorldNotes(
      { ...serializeWorldNotes(NOTES_AT_CAP), future_field: 1 },
      { onMalformed: vi.fn() },
    );

    expect(parsed).toEqual(NOTES_AT_CAP);
  });

  it('stores each history text once, however many versions share it', () => {
    const stored = serializeWorldNotes(NOTES_AT_CAP);

    expect(stored.history).toMatchObject({ snapshots: expect.any(Array) });
    expect(Object.values((stored.history as { texts: Record<string, string> }).texts)).toEqual([
      EARLY_TEXT,
      'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
    ]);
  });

  const TRANSCRIPT = [
    { content: 'Картинка: маяк 🌫️', role: 'user' },
    { content: 'Смотритель — Ингрид.', role: 'assistant' },
    { content: 'Стучу в дверь.', role: 'user' },
    { content: 'Ингрид открывает: повязка на глазу.', role: 'assistant' },
  ] as const;
  const STORED_LATE = worldNotesCoverageOf(TRANSCRIPT);
  const STORED_EARLY = worldNotesCoverageOf(TRANSCRIPT.slice(0, 2));

  function legacyBlock(updatedBy: 'model' | 'user'): Record<string, unknown> {
    return {
      coverage: { last_message_hash: STORED_LATE.lastMessageHash, message_count: 4 },
      enabled: true,
      previous: { coverage: { last_message_hash: STORED_EARLY.lastMessageHash, message_count: 2 }, text: EARLY_TEXT },
      revision: 3,
      text: 'Ингрид в повязке.',
      updated_at: '2026-12-03T09:00:00.000Z',
      updated_by: updatedBy,
    };
  }

  it('starts the history of a chat stored before it from the one earlier version that chat kept', () => {
    expect(parseStoredWorldNotes(legacyBlock('model'), { onMalformed: vi.fn() }, TRANSCRIPT)).toEqual({
      anchor: STORED_LATE,
      chronicle: null,
      coverage: STORED_LATE,
      enabled: true,
      history: [
        {
          anchor: STORED_EARLY,
          chronicle: null,
          coverage: STORED_EARLY,
          text: EARLY_TEXT,
          updatedAt: null,
          updatedBy: 'model',
        },
      ],
      pinned: '',
      revision: 3,
      text: 'Ингрид в повязке.',
      updatedAt: '2026-12-03T09:00:00.000Z',
      updatedBy: 'model',
    });
    expect(
      parseStoredWorldNotes(
        { ...legacyBlock('model'), previous: { coverage: null, text: '' } },
        { onMalformed: vi.fn() },
        TRANSCRIPT,
      ),
    ).toMatchObject({ history: [] });
  });

  it.each([
    ['written by the user', legacyBlock('user'), TRANSCRIPT],
    ['whose coverage the transcript no longer holds', legacyBlock('model'), TRANSCRIPT.slice(0, 3)],
    ['read without its transcript', legacyBlock('model'), null],
  ])('gives notes stored before the history and %s no anchor, so nothing rolls them back', (_name, stored, transcript) => {
    expect(parseStoredWorldNotes(stored, { onMalformed: vi.fn() }, transcript)).toMatchObject({
      anchor: null,
      text: 'Ингрид в повязке.',
    });
  });

  it('reads a stored history past the snapshot cap as its newest snapshots', () => {
    const history = Array.from({ length: WORLD_NOTES_HISTORY_MAX_SNAPSHOTS + 3 }, (_, index) => ({
      ...EARLY_SNAPSHOT,
      anchor: { lastMessageHash: 'fedcba9876543210', messageCount: index + 1 },
    }));

    const parsed = parseStoredWorldNotes(serializeWorldNotes({ ...NOTES_AT_CAP, history }), { onMalformed: vi.fn() });

    expect(parsed.history).toEqual(history.slice(3));
  });

  it.each([
    [
      'a snapshot that is not an object',
      (history: { snapshots: unknown[] }) => history.snapshots.splice(1, 1, 'снимок'),
    ],
    [
      'a snapshot whose text is missing',
      (history: { snapshots: unknown[] }) =>
        history.snapshots.splice(1, 1, { anchor: null, coverage: null, text: 'x' }),
    ],
    [
      'a snapshot with a negative message count',
      (history: { snapshots: unknown[] }) =>
        history.snapshots.splice(1, 1, {
          ...(history.snapshots[1] as object),
          anchor: { last_message_hash: '', message_count: -1 },
        }),
    ],
  ])('skips %s and reports it, keeping the rest of the notes', (_name, damage) => {
    const stored = JSON.parse(JSON.stringify(serializeWorldNotes(NOTES_AT_CAP))) as {
      history: { snapshots: unknown[] };
    };
    damage(stored.history);
    const onDamagedHistory = vi.fn();
    const onMalformed = vi.fn();

    expect(parseStoredWorldNotes(stored, { onDamagedHistory, onMalformed })).toEqual({
      ...NOTES_AT_CAP,
      history: [NOTES_AT_CAP.history[0], NOTES_AT_CAP.history[2]],
    });
    expect(onDamagedHistory).toHaveBeenCalledWith(1);
    expect(onMalformed).not.toHaveBeenCalled();
  });

  it('skips every snapshot of a text over the cap, and reads a history that is not an object as empty', () => {
    const stored = JSON.parse(JSON.stringify(serializeWorldNotes(NOTES_AT_CAP))) as {
      history: { texts: Record<string, string> };
    };
    for (const key of Object.keys(stored.history.texts)) {
      stored.history.texts[key] = 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH + 1);
    }
    const onDamagedHistory = vi.fn();

    expect(parseStoredWorldNotes(stored, { onDamagedHistory, onMalformed: vi.fn() }).history).toEqual([]);
    expect(onDamagedHistory).toHaveBeenCalledWith(3);
    expect(
      parseStoredWorldNotes({ ...stored, history: 'история' }, { onDamagedHistory, onMalformed: vi.fn() }),
    ).toMatchObject({ history: [], text: NOTES_AT_CAP.text });
  });
});
