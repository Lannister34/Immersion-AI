import type { ChatSessionDto, UpdateChatWorldNotesCommand } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatWorldNotesConflictError } from '../domain/chat-errors.js';
import { changeTranscriptWorldNotes, touchChangedTranscript } from '../domain/transcript-header-edits.js';
import { worldNotesCoverageOf } from '../domain/world-notes-coverage.js';
import { recordWorldNotesSnapshot } from '../domain/world-notes-history.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface UpdateChatWorldNotesInput {
  chatId: string;
  command: UpdateChatWorldNotesCommand;
}

export interface UpdateChatWorldNotesDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatWorldNotes(
  { chatId, command }: UpdateChatWorldNotesInput,
  { clock, profile, transcripts }: UpdateChatWorldNotesDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) => {
    const saved = changeTranscriptWorldNotes(transcript, (current, messages) => {
      if (current.text === command.text && current.pinned === command.pinned) {
        return current;
      }

      if (current.revision !== command.expectedRevision) {
        throw new ChatWorldNotesConflictError(chatId, command.expectedRevision, current.revision);
      }

      const edited =
        current.text === command.text
          ? { ...current, updatedAt, updatedBy: 'user' as const }
          : recordWorldNotesSnapshot(current, {
              anchor: worldNotesCoverageOf(messages),
              chronicle: command.text === '' ? { from: 0, to: 0 } : current.chronicle,
              coverage: current.coverage,
              text: command.text,
              updatedAt,
              updatedBy: 'user',
            });

      return { ...edited, pinned: command.pinned, revision: current.revision + 1 };
    });

    return touchChangedTranscript(transcript, saved, updatedAt);
  });

  return toChatSessionResponse(session, profile);
}
