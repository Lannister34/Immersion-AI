import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import type {
  ChatMessageRecord,
  ChatWorldNotesRecord,
  WorldNotesChronicleRecord,
  WorldNotesCoverageRecord,
} from '../domain/chat-records.js';
import type { ChatRepository } from './chat-repository.js';
import { worldNotesCoverageOf } from './world-notes-coverage.js';
import { recordWorldNotesSnapshot, sameWorldNotesAnchor } from './world-notes-history.js';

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
  readonly chatRepository: Pick<ChatRepository, 'updateGenericChatWorldNotes'>;
  readonly clock: Clock;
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
  { chatRepository, clock }: RecordModelWorldNotesDependencies,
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

  const session = await chatRepository.updateGenericChatWorldNotes(
    input.chatId,
    (current, messages): ChatWorldNotesRecord => {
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
    },
    null,
  );

  return session === null ? 'missing' : outcome;
}
