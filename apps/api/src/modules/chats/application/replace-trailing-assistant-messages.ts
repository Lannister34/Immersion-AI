import type { ChatSessionDto } from '@immersion/contracts/chats';

import { ChatNotFoundError } from './append-chat-messages.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';
import type { TranscriptPrecondition } from './transcript-precondition.js';

export interface AssistantReplyInput {
  readonly content: string;
  readonly createdAt: string;
  readonly reasoning: string | null;
  readonly stoppedAtTokenLimit: boolean;
}

export interface TrailingAssistantMessagesReplacement {
  readonly answeredContent: string;
  readonly expected: TranscriptPrecondition;
  readonly replacedContents: readonly string[];
  readonly reply: AssistantReplyInput;
}

export interface ReplaceTrailingAssistantMessagesCommand extends TrailingAssistantMessagesReplacement {
  readonly chatId: string;
}

export interface ReplaceTrailingAssistantMessagesDependencies {
  readonly chatRepository: Pick<ChatRepository, 'replaceTrailingGenericChatMessages'>;
  readonly profile: ProfileUserNameSource;
}

export async function replaceTrailingAssistantMessages(
  { answeredContent, chatId, expected, replacedContents, reply }: ReplaceTrailingAssistantMessagesCommand,
  { chatRepository, profile }: ReplaceTrailingAssistantMessagesDependencies,
): Promise<ChatSessionDto> {
  const session = await chatRepository.replaceTrailingGenericChatMessages(chatId, {
    answered: { content: answeredContent, role: 'user' },
    expected,
    replaced: replacedContents.map((content) => ({ content, role: 'assistant' })),
    replacement: { ...reply, role: 'assistant' },
  });

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  return toChatSessionResponse(session, profile);
}
