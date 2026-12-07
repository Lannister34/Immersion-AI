import type { ChatSessionDto } from '@immersion/contracts/chats';

import { ChatNotFoundError } from './append-chat-messages.js';
import { assertTranscriptUnchanged } from './assert-transcript-unchanged.js';
import type { ChatRepository } from './chat-repository.js';
import { chatSessionPrefixOf } from './chat-session-prefix.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';
import type { TranscriptPrecondition } from './transcript-precondition.js';

export interface ChatSessionPrefixQuery {
  readonly expected: TranscriptPrecondition;
  readonly keptMessageCount: number;
}

export interface GetChatSessionPrefixCommand extends ChatSessionPrefixQuery {
  readonly chatId: string;
}

export interface GetChatSessionPrefixDependencies {
  readonly chatRepository: Pick<ChatRepository, 'getGenericChatSession'>;
  readonly profile: ProfileUserNameSource;
}

export async function getChatSessionPrefix(
  { chatId, expected, keptMessageCount }: GetChatSessionPrefixCommand,
  { chatRepository, profile }: GetChatSessionPrefixDependencies,
): Promise<ChatSessionDto> {
  const session = await chatRepository.getGenericChatSession(chatId);

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  assertTranscriptUnchanged(chatId, session.messages, expected);

  return toChatSessionResponse(chatSessionPrefixOf(session, keptMessageCount), profile);
}
