import { createHash } from 'node:crypto';

import type {
  ChatMessageRecord,
  ChatWorldNotesRecord,
  WorldNotesCoverageRecord,
  WorldNotesPreviousRecord,
} from './chat-records.js';

type CoveredMessage = Pick<ChatMessageRecord, 'content' | 'role'>;

const MESSAGE_HASH_LENGTH = 16;

export function worldNotesMessageHash(message: CoveredMessage): string {
  return createHash('sha256')
    .update(`${message.role}\n${message.content}`, 'utf8')
    .digest('hex')
    .slice(0, MESSAGE_HASH_LENGTH);
}

export function worldNotesCoverageOf(messages: readonly CoveredMessage[]): WorldNotesCoverageRecord {
  const lastMessage = messages.at(-1);

  return {
    lastMessageHash: lastMessage ? worldNotesMessageHash(lastMessage) : '',
    messageCount: messages.length,
  };
}

export function isWorldNotesCoverageConsistent(
  coverage: WorldNotesCoverageRecord | null,
  messages: readonly CoveredMessage[],
): boolean {
  if (coverage === null || coverage.messageCount === 0) {
    return true;
  }

  const lastCovered = messages[coverage.messageCount - 1];

  return lastCovered !== undefined && worldNotesMessageHash(lastCovered) === coverage.lastMessageHash;
}

export function isWorldNotesBehindTranscript(
  notes: ChatWorldNotesRecord,
  messages: readonly CoveredMessage[],
): boolean {
  if (!notes.enabled || !messages.some((message) => message.role === 'assistant')) {
    return false;
  }

  if (!isWorldNotesCoverageConsistent(notes.coverage, messages)) {
    return true;
  }

  return (notes.coverage?.messageCount ?? 0) < messages.length;
}

function canRollBack(
  notes: ChatWorldNotesRecord,
  messages: readonly CoveredMessage[],
): notes is ChatWorldNotesRecord & { previous: WorldNotesPreviousRecord } {
  return (
    notes.updatedBy === 'model' &&
    notes.previous !== null &&
    !isWorldNotesCoverageConsistent(notes.coverage, messages) &&
    isWorldNotesCoverageConsistent(notes.previous.coverage, messages)
  );
}

export function reconcileWorldNotesWithTranscript(
  notes: ChatWorldNotesRecord,
  messages: readonly CoveredMessage[],
  updatedAt: string,
): ChatWorldNotesRecord {
  if (!canRollBack(notes, messages)) {
    return notes;
  }

  const textChanges = notes.previous.text !== notes.text;

  return {
    ...notes,
    coverage: notes.previous.coverage,
    previous: null,
    revision: textChanges ? notes.revision + 1 : notes.revision,
    text: notes.previous.text,
    updatedAt: textChanges ? updatedAt : notes.updatedAt,
  };
}
