import { createHash } from 'node:crypto';

import {
  type ChatMessageRecord,
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
  type WorldNotesChronicleRecord,
  type WorldNotesCoverageRecord,
  type WorldNotesSnapshotRecord,
} from '../application/chat-records.js';
import { isWorldNotesCoverageConsistent } from '../application/world-notes-coverage.js';
import { boundWorldNotesHistory } from '../application/world-notes-history.js';
import {
  type StoredWorldNotes,
  type StoredWorldNotesChronicle,
  StoredWorldNotesChronicleSchema,
  type StoredWorldNotesCoverage,
  type StoredWorldNotesHistory,
  StoredWorldNotesHistorySchema,
  StoredWorldNotesPreviousSchema,
  StoredWorldNotesSchema,
  type StoredWorldNotesSnapshot,
  StoredWorldNotesSnapshotSchema,
  StoredWorldNotesTextSchema,
} from './stored-world-notes-schema.js';

const TEXT_KEY_LENGTH = 16;

type TranscriptMessage = Pick<ChatMessageRecord, 'content' | 'role'>;

export interface StoredWorldNotesListeners {
  readonly onDamagedChronicle?: (damagedRanges: number) => void;
  readonly onDamagedHistory?: (skippedSnapshots: number) => void;
  readonly onMalformed: () => void;
}

type ChronicleReader = (value: unknown) => WorldNotesChronicleRecord | null;

interface ParsedHistory {
  readonly skipped: number;
  readonly snapshots: WorldNotesSnapshotRecord[];
}

function toCoverageRecord(coverage: StoredWorldNotesCoverage | null): WorldNotesCoverageRecord | null {
  return coverage ? { lastMessageHash: coverage.last_message_hash, messageCount: coverage.message_count } : null;
}

function toStoredWorldNotesCoverage(coverage: WorldNotesCoverageRecord | null): StoredWorldNotesCoverage | null {
  return coverage ? { last_message_hash: coverage.lastMessageHash, message_count: coverage.messageCount } : null;
}

function chronicleReader(onDamaged: () => void): ChronicleReader {
  return (value) => {
    if (value === undefined) return null;
    const parsed = StoredWorldNotesChronicleSchema.safeParse(value);
    if (!parsed.success) {
      onDamaged();
      return null;
    }
    return parsed.data === null ? null : { from: parsed.data.from, to: parsed.data.to };
  };
}

function toStoredChronicle(chronicle: WorldNotesChronicleRecord | null): StoredWorldNotesChronicle {
  return chronicle ? { from: chronicle.from, to: chronicle.to } : null;
}

function worldNotesTextKey(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, TEXT_KEY_LENGTH);
}

function parseLegacyPrevious(previous: unknown): ParsedHistory {
  if (previous === undefined || previous === null) {
    return { skipped: 0, snapshots: [] };
  }

  const parsed = StoredWorldNotesPreviousSchema.safeParse(previous);
  if (!parsed.success) {
    return { skipped: 1, snapshots: [] };
  }
  if (parsed.data.text === '' && parsed.data.coverage === null) {
    return { skipped: 0, snapshots: [] };
  }

  const coverage = toCoverageRecord(parsed.data.coverage);
  return {
    skipped: 0,
    snapshots: [
      {
        anchor: coverage,
        chronicle: null,
        coverage,
        text: parsed.data.text,
        updatedAt: null,
        updatedBy: 'model',
      },
    ],
  };
}

function parseSnapshot(
  value: unknown,
  texts: Readonly<Record<string, unknown>>,
  readChronicle: ChronicleReader,
): WorldNotesSnapshotRecord | null {
  const snapshot = StoredWorldNotesSnapshotSchema.safeParse(value);
  if (!snapshot.success || !Object.hasOwn(texts, snapshot.data.text)) {
    return null;
  }

  const text = StoredWorldNotesTextSchema.safeParse(texts[snapshot.data.text]);
  if (!text.success) {
    return null;
  }

  return {
    anchor: toCoverageRecord(snapshot.data.anchor),
    chronicle: readChronicle(snapshot.data.chronicle),
    coverage: toCoverageRecord(snapshot.data.coverage),
    text: text.data,
    updatedAt: snapshot.data.updated_at,
    updatedBy: snapshot.data.updated_by,
  };
}

function parseHistory(history: unknown, previous: unknown, readChronicle: ChronicleReader): ParsedHistory {
  if (history === undefined) {
    return parseLegacyPrevious(previous);
  }

  const parsed = StoredWorldNotesHistorySchema.safeParse(history);
  if (!parsed.success) {
    return { skipped: 1, snapshots: [] };
  }

  const snapshots: WorldNotesSnapshotRecord[] = [];
  let skipped = 0;
  for (const value of parsed.data.snapshots) {
    const snapshot = parseSnapshot(value, parsed.data.texts, readChronicle);
    if (snapshot) {
      snapshots.push(snapshot);
    } else {
      skipped += 1;
    }
  }

  return { skipped, snapshots };
}

function legacyAnchor(
  stored: { readonly updated_by: 'model' | 'user' | null },
  coverage: WorldNotesCoverageRecord | null,
  transcript: readonly TranscriptMessage[] | null,
): WorldNotesCoverageRecord | null {
  const trusted =
    stored.updated_by === 'model' && transcript !== null && isWorldNotesCoverageConsistent(coverage, transcript);
  return trusted ? coverage : null;
}

function storedChronicle(
  stored: { readonly chronicle?: unknown; readonly text: string },
  readChronicle: ChronicleReader,
): WorldNotesChronicleRecord | null {
  if (stored.chronicle === undefined) {
    return stored.text === '' ? { from: 0, to: 0 } : null;
  }
  return readChronicle(stored.chronicle);
}

export function parseStoredWorldNotes(
  value: unknown,
  { onDamagedChronicle, onDamagedHistory, onMalformed }: StoredWorldNotesListeners,
  transcript: readonly TranscriptMessage[] | null = null,
): ChatWorldNotesRecord {
  if (value === null || value === undefined) {
    return createDefaultChatWorldNotes();
  }

  const parsed = StoredWorldNotesSchema.safeParse(value);

  if (!parsed.success) {
    onMalformed();
    return createDefaultChatWorldNotes();
  }

  const stored = parsed.data;
  const coverage = toCoverageRecord(stored.coverage);
  let damagedChronicles = 0;
  const readChronicle = chronicleReader(() => {
    damagedChronicles += 1;
  });
  const history = parseHistory(stored.history, stored.previous, readChronicle);
  const chronicle = storedChronicle(stored, readChronicle);

  if (history.skipped > 0) {
    onDamagedHistory?.(history.skipped);
  }
  if (damagedChronicles > 0) {
    onDamagedChronicle?.(damagedChronicles);
  }

  return {
    anchor: stored.anchor === undefined ? legacyAnchor(stored, coverage, transcript) : toCoverageRecord(stored.anchor),
    chronicle,
    coverage,
    enabled: stored.enabled,
    history: boundWorldNotesHistory(history.snapshots),
    pinned: stored.pinned,
    revision: stored.revision,
    text: stored.text,
    updatedAt: stored.updated_at,
    updatedBy: stored.updated_by,
  };
}

function serializeHistory(history: readonly WorldNotesSnapshotRecord[]): StoredWorldNotesHistory {
  const snapshots: StoredWorldNotesSnapshot[] = [];
  const texts: Record<string, string> = {};

  for (const snapshot of history) {
    const key = worldNotesTextKey(snapshot.text);
    const known = texts[key];
    if (known !== undefined && known !== snapshot.text) {
      continue;
    }
    texts[key] = snapshot.text;
    snapshots.push({
      anchor: toStoredWorldNotesCoverage(snapshot.anchor),
      chronicle: toStoredChronicle(snapshot.chronicle),
      coverage: toStoredWorldNotesCoverage(snapshot.coverage),
      text: key,
      updated_at: snapshot.updatedAt,
      updated_by: snapshot.updatedBy,
    });
  }

  return { snapshots, texts };
}

export function serializeWorldNotes(notes: ChatWorldNotesRecord): StoredWorldNotes {
  return {
    anchor: toStoredWorldNotesCoverage(notes.anchor),
    chronicle: toStoredChronicle(notes.chronicle),
    coverage: toStoredWorldNotesCoverage(notes.coverage),
    enabled: notes.enabled,
    history: serializeHistory(notes.history),
    pinned: notes.pinned,
    revision: notes.revision,
    text: notes.text,
    updated_at: notes.updatedAt,
    updated_by: notes.updatedBy,
  };
}
