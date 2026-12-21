import type { ChatSessionDto } from '@immersion/contracts/chats';

import { ChatNotFoundError } from '../domain/chat-errors.js';
import type { AppendChatMessageInput } from '../domain/chat-records.js';
import type { AppendGenericChatMessagesOptions, ChatRepository } from './chat-repository.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface AppendChatMessagesCommand extends AppendGenericChatMessagesOptions {
  chatId: string;
  messages: AppendChatMessageInput[];
}

export interface AppendChatMessagesDependencies {
  readonly chatRepository: Pick<ChatRepository, 'appendGenericChatMessages'>;
  readonly profile: ProfileUserNameSource;
}

export async function appendChatMessages(
  { chatId, messages, ...options }: AppendChatMessagesCommand,
  dependencies: AppendChatMessagesDependencies,
): Promise<ChatSessionDto> {
  const session = await dependencies.chatRepository.appendGenericChatMessages(chatId, messages, options);

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  return toChatSessionResponse(session, dependencies.profile);
}
