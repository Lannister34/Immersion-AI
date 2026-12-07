import {
  type ChatReplyGenerationResponse,
  ChatReplyGenerationResponseSchema,
  type StartChatReplyGenerationCommand,
} from '@immersion/contracts/generation';

import { ChatNotFoundError } from '../../chats/index.js';
import {
  appendUserMessageForChatReply,
  type ChatReplyGenerationDependencies,
  completeChatReplyContinuationForSession,
  completeChatReplyForSession,
  getAnswerableUserMessage,
  refuseNewChatReplyThatCannotFit,
} from './chat-reply-generation.js';
import type { GenerationOptions } from './generation-ports.js';

export async function generateChatReply(
  command: StartChatReplyGenerationCommand,
  services: Omit<ChatReplyGenerationDependencies, 'commit'>,
  options: GenerationOptions = {},
): Promise<ChatReplyGenerationResponse> {
  const dependencies: ChatReplyGenerationDependencies = { ...services, commit: (persist) => persist() };
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  if (command.mode === 'continue') {
    return ChatReplyGenerationResponseSchema.parse(
      await completeChatReplyContinuationForSession(command, session, dependencies, options),
    );
  }

  if (command.mode === 'answer') {
    getAnswerableUserMessage(command.chatId, session);

    return ChatReplyGenerationResponseSchema.parse(
      await completeChatReplyForSession(command, session, dependencies, options),
    );
  }

  await refuseNewChatReplyThatCannotFit(command, session, dependencies);
  const sessionAfterUserMessage = await appendUserMessageForChatReply(command, dependencies);

  return ChatReplyGenerationResponseSchema.parse(
    await completeChatReplyForSession(command, sessionAfterUserMessage, dependencies, options),
  );
}
