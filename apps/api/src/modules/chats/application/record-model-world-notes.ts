import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import type { ChatMessageRecord, ChatWorldNotesRecord, WorldNotesCoverageRecord } from './chat-records.js';
import type { ChatRepository } from './chat-repository.js';
import { isWorldNotesCoverageConsistent, worldNotesCoverageOf } from './world-notes-coverage.js';

export interface RecordModelWorldNotesInput {
  readonly chatId: string;
  readonly coveredMessages: readonly Pick<ChatMessageRecord, 'content' | 'role'>[];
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

export async function recordModelWorldNotes(
  input: RecordModelWorldNotesInput,
  { chatRepository, clock }: RecordModelWorldNotesDependencies,
): Promise<RecordModelWorldNotesOutcome> {
  if (input.text !== null && input.text.length > WORLD_NOTES_TEXT_MAX_LENGTH) {
    throw new RangeError(`World notes text exceeds ${WORLD_NOTES_TEXT_MAX_LENGTH} characters.`);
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
      if (!isWorldNotesCoverageConsistent(coverage, messages)) {
        outcome = 'transcript-changed';
        return current;
      }

      const previous = { coverage: current.coverage, text: current.text };
      if (input.text === null || input.text === current.text) {
        outcome = 'unchanged';
        return sameCoverage(current.coverage, coverage) ? current : { ...current, coverage, previous };
      }

      return {
        ...current,
        coverage,
        previous,
        revision: current.revision + 1,
        text: input.text,
        updatedAt,
        updatedBy: 'model',
      };
    },
    null,
  );

  return session === null ? 'missing' : outcome;
}
