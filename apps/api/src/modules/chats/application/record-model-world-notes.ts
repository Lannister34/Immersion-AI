import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatNotFoundError } from '../domain/chat-errors.js';
import type { ChatMessageRecord, WorldNotesChronicleRecord, WorldNotesCoverageRecord } from '../domain/chat-records.js';
import { changeTranscriptWorldNotes, type WorldNotesChange } from '../domain/transcript-header-edits.js';
import { worldNotesCoverageOf } from '../domain/world-notes-coverage.js';
import { recordWorldNotesSnapshot, sameWorldNotesAnchor } from '../domain/world-notes-history.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';

type CoveredMessage = Pick<ChatMessageRecord, 'content' | 'role'>;

export interface RecordModelWorldNotesInput {
  readonly chatId: string;
  readonly chronicle: WorldNotesChronicleRecord;
  readonly coveredMessages: readonly CoveredMessage[];
  readonly expectedRevision: number;
  readonly text: string | null;
}

export type RecordModelWorldNotesOutcome =
  | 'disabled'
  | 'missing'
  | 'revision-changed'
  | 'transcript-changed'
  | 'unchanged'
  | 'written';

export interface RecordModelWorldNotesDependencies {
  readonly clock: Clock;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

function sameCoverage(left: WorldNotesCoverageRecord | null, right: WorldNotesCoverageRecord): boolean {
  return left?.messageCount === right.messageCount && left.lastMessageHash === right.lastMessageHash;
}

function sameChronicle(left: WorldNotesChronicleRecord | null, right: WorldNotesChronicleRecord): boolean {
  return left?.from === right.from && left.to === right.to;
}

function startsWithCoveredMessages(messages: readonly CoveredMessage[], covered: readonly CoveredMessage[]): boolean {
  return (
    covered.length <= messages.length &&
    covered.every(
      (message, index) => messages[index]?.role === message.role && messages[index]?.content === message.content,
    )
  );
}

export async function recordModelWorldNotes(
  input: RecordModelWorldNotesInput,
  { clock, transcripts }: RecordModelWorldNotesDependencies,
): Promise<RecordModelWorldNotesOutcome> {
  if (input.text !== null && input.text.length > WORLD_NOTES_TEXT_MAX_LENGTH) {
    throw new RangeError(`World notes text exceeds ${WORLD_NOTES_TEXT_MAX_LENGTH} characters.`);
  }
  if (input.chronicle.from > input.chronicle.to || input.chronicle.to > input.coveredMessages.length) {
    throw new RangeError('The world notes chronicle cannot reach past the messages the model read.');
  }
  const updatedAt = clock.now().toISOString();
  const coverage = worldNotesCoverageOf(input.coveredMessages);
  let outcome: RecordModelWorldNotesOutcome = 'written';

  const recordNotes: WorldNotesChange = (current, messages) => {
    if (!current.enabled) {
      outcome = 'disabled';
      return current;
    }
    if (current.revision !== input.expectedRevision) {
      outcome = 'revision-changed';
      return current;
    }
    if (!startsWithCoveredMessages(messages, input.coveredMessages)) {
      outcome = 'transcript-changed';
      return current;
    }

    if (input.text === null || input.text === current.text) {
      outcome = 'unchanged';
      if (
        sameCoverage(current.coverage, coverage) &&
        sameWorldNotesAnchor(current.anchor, coverage) &&
        sameChronicle(current.chronicle, input.chronicle)
      ) {
        return current;
      }
      return recordWorldNotesSnapshot(current, {
        anchor: coverage,
        chronicle: input.chronicle,
        coverage,
        text: current.text,
        updatedAt: current.updatedAt,
        updatedBy: current.updatedBy,
      });
    }

    return {
      ...recordWorldNotesSnapshot(current, {
        anchor: coverage,
        chronicle: input.chronicle,
        coverage,
        text: input.text,
        updatedAt,
        updatedBy: 'model',
      }),
      revision: current.revision + 1,
    };
  };

  try {
    await transcripts.mutate(input.chatId, (transcript) => changeTranscriptWorldNotes(transcript, recordNotes));
  } catch (error) {
    if (error instanceof ChatNotFoundError) {
      return 'missing';
    }
    throw error;
  }

  return outcome;
}
