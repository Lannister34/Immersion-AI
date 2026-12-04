import {
  type ChatWorldNotesRecord,
  createDefaultChatWorldNotes,
  type WorldNotesCoverageRecord,
} from '../application/chat-records.js';
import {
  type StoredWorldNotes,
  type StoredWorldNotesCoverage,
  StoredWorldNotesSchema,
} from './stored-world-notes-schema.js';

function toCoverageRecord(coverage: StoredWorldNotesCoverage | null): WorldNotesCoverageRecord | null {
  return coverage ? { lastMessageHash: coverage.last_message_hash, messageCount: coverage.message_count } : null;
}

function toStoredWorldNotesCoverage(coverage: WorldNotesCoverageRecord | null): StoredWorldNotesCoverage | null {
  return coverage ? { last_message_hash: coverage.lastMessageHash, message_count: coverage.messageCount } : null;
}

export function parseStoredWorldNotes(value: unknown, onMalformed: () => void): ChatWorldNotesRecord {
  if (value === null || value === undefined) {
    return createDefaultChatWorldNotes();
  }

  const parsed = StoredWorldNotesSchema.safeParse(value);

  if (!parsed.success) {
    onMalformed();
    return createDefaultChatWorldNotes();
  }

  const stored = parsed.data;

  return {
    coverage: toCoverageRecord(stored.coverage),
    enabled: stored.enabled,
    pinned: stored.pinned,
    previous: stored.previous
      ? { coverage: toCoverageRecord(stored.previous.coverage), text: stored.previous.text }
      : null,
    revision: stored.revision,
    text: stored.text,
    updatedAt: stored.updated_at,
    updatedBy: stored.updated_by,
  };
}

export function serializeWorldNotes(notes: ChatWorldNotesRecord): StoredWorldNotes {
  return {
    coverage: toStoredWorldNotesCoverage(notes.coverage),
    enabled: notes.enabled,
    pinned: notes.pinned,
    previous: notes.previous
      ? { coverage: toStoredWorldNotesCoverage(notes.previous.coverage), text: notes.previous.text }
      : null,
    revision: notes.revision,
    text: notes.text,
    updated_at: notes.updatedAt,
    updated_by: notes.updatedBy,
  };
}
