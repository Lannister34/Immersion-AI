import {
  type RegenerateChatReplyCommand,
  type StartChatReplyCommand,
  type StartChatReplyGenerationJobResponse,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';

import { ChatNotFoundError } from '../../chats/index.js';
import { assertChatReplyFitsContext, completeChatReplyRegeneration } from './chat-reply-generation.js';
import { planChatReplyRegeneration } from './chat-reply-regeneration.js';
import type { ChatSessionPort } from './generation-ports.js';
import type { StartChatReplyGenerationJobDependencies } from './start-chat-reply-generation-job.js';

export interface RegenerateChatReplyJobDependencies extends StartChatReplyGenerationJobDependencies {
  readonly chats: StartChatReplyGenerationJobDependencies['chats'] & Pick<ChatSessionPort, 'getChatSessionPrefix'>;
}

export async function regenerateChatReplyJob(
  command: RegenerateChatReplyCommand,
  dependencies: RegenerateChatReplyJobDependencies,
): Promise<StartChatReplyGenerationJobResponse> {
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  const regeneration = planChatReplyRegeneration(session);
  const sessionForPrompt = await dependencies.chats.getChatSessionPrefix(command.chatId, {
    expected: regeneration.expected,
    keptMessageCount: regeneration.keptMessageCount,
  });

  await assertChatReplyFitsContext(sessionForPrompt, dependencies);

  const startCommand: StartChatReplyCommand = {
    chatId: command.chatId,
    message: regeneration.userMessage.content,
    mode: 'reply',
  };
  const job = dependencies.generationJobs.createChatReplyJob({
    chatId: command.chatId,
    command: startCommand,
  });

  dependencies.generationJobs.runChatReplyJob(job.id, async ({ commit, publishDelta, signal }) => {
    const response = await completeChatReplyRegeneration(
      startCommand,
      sessionForPrompt,
      {
        answeredContent: regeneration.userMessage.content,
        expected: regeneration.expected,
        replacedContents: regeneration.droppedMessages.map(({ content }) => content),
      },
      { ...dependencies, commit },
      {
        onDelta: publishDelta,
        signal,
      },
    );

    return response.session;
  });

  return StartChatReplyGenerationJobResponseSchema.parse({
    job,
    session: sessionForPrompt,
  });
}
