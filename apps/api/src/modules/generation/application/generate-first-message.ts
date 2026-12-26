import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type GenerateFirstMessageCommand,
  type GenerateFirstMessageResponse,
  GenerateFirstMessageResponseSchema,
} from '@immersion/contracts/generation';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatNotFoundError, ChatTranscriptChangedError, transcriptPreconditionOf } from '../../chats/index.js';
import type { ChatCompletionClient } from './chat-completion-client.js';
import { buildChatReplyRequest, type ChatReplyRequestDependencies } from './chat-reply-request.js';
import { ChatNotEmptyError } from './generation-errors.js';
import type { ChatSessionPort, GenerationOptions } from './generation-ports.js';
import { buildOpeningInstruction } from './opening-instruction.js';

export interface GenerateFirstMessageDependencies extends ChatReplyRequestDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly chats: Pick<ChatSessionPort, 'appendChatMessages' | 'getChatSession' | 'readChatAttachmentDataUrl'>;
  readonly clock: Clock;
}

export async function generateFirstMessage(
  command: GenerateFirstMessageCommand,
  dependencies: GenerateFirstMessageDependencies,
  options: GenerationOptions = {},
): Promise<GenerateFirstMessageResponse> {
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  if (session.messages.length > 0) {
    throw new ChatNotEmptyError(command.chatId);
  }

  const request = await buildChatReplyRequest(session, dependencies, {
    buildTrailingInstruction: ({ settings, subject }) =>
      buildOpeningInstruction({
        responseLanguage: settings.profile.responseLanguage,
        subject,
        userName: session.userName,
      }),
    signal: options.signal,
  });
  const completion = await dependencies.chatCompletionClient.completeChat(request);
  let sessionAfterFirstMessage: ChatSessionDto;
  try {
    sessionAfterFirstMessage = await dependencies.chats.appendChatMessages(
      command.chatId,
      [
        {
          role: 'assistant',
          content: completion.content,
          createdAt: dependencies.clock.now().toISOString(),
          stoppedAtTokenLimit: completion.finishReason === 'length',
        },
      ],
      { expected: transcriptPreconditionOf(session.messages) },
    );
  } catch (error) {
    if (error instanceof ChatTranscriptChangedError) {
      throw new ChatNotEmptyError(command.chatId);
    }
    throw error;
  }

  return GenerateFirstMessageResponseSchema.parse({
    session: sessionAfterFirstMessage,
  });
}
