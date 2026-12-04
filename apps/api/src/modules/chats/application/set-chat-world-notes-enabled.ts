import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatNotFoundError } from './append-chat-messages.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface SetChatWorldNotesEnabledInput {
  chatId: string;
  enabled: boolean;
}

export interface SetChatWorldNotesEnabledDependencies {
  readonly chatRepository: Pick<ChatRepository, 'updateGenericChatWorldNotes'>;
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
}

export async function setChatWorldNotesEnabled(
  { chatId, enabled }: SetChatWorldNotesEnabledInput,
  { chatRepository, clock, profile }: SetChatWorldNotesEnabledDependencies,
): Promise<ChatSessionDto> {
  const session = await chatRepository.updateGenericChatWorldNotes(
    chatId,
    (current) => (current.enabled === enabled ? current : { ...current, enabled }),
    clock.now().toISOString(),
  );

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  return toChatSessionResponse(session, profile);
}
