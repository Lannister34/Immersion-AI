import type { ChatSessionDto, UpdateChatWorldNotesCommand } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatNotFoundError } from './append-chat-messages.js';
import { ChatWorldNotesConflictError } from './chat-conflicts.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';
import { worldNotesCoverageOf } from './world-notes-coverage.js';
import { recordWorldNotesSnapshot } from './world-notes-history.js';

export interface UpdateChatWorldNotesInput {
  chatId: string;
  command: UpdateChatWorldNotesCommand;
}

export interface UpdateChatWorldNotesDependencies {
  readonly chatRepository: Pick<ChatRepository, 'updateGenericChatWorldNotes'>;
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
}

export async function updateChatWorldNotes(
  { chatId, command }: UpdateChatWorldNotesInput,
  { chatRepository, clock, profile }: UpdateChatWorldNotesDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await chatRepository.updateGenericChatWorldNotes(
    chatId,
    (current, messages) => {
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
    },
    updatedAt,
  );

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  return toChatSessionResponse(session, profile);
}
