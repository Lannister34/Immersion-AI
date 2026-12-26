import type { RegenerateChatReplyCommand, StartChatReplyGenerationJobResponse } from '@immersion/contracts/generation';

import { ChatNotFoundError } from '../../chats/index.js';
import { assertChatReplyFitsContext, completeChatReplyRegeneration } from './chat-reply-generation.js';
import { launchChatReplyJob } from './chat-reply-job-launcher.js';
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

  const { droppedMessages, expected, keptMessageCount, userMessage } = planChatReplyRegeneration(session);
  const sessionForPrompt = await dependencies.chats.getChatSessionPrefix(command.chatId, {
    expected,
    keptMessageCount,
  });

  await assertChatReplyFitsContext(sessionForPrompt, dependencies);

  const replaced = {
    answeredContent: userMessage.content,
    expected,
    replacedContents: droppedMessages.map(({ content }) => content),
  };

  return launchChatReplyJob(dependencies.generationJobs, {
    chatId: command.chatId,
    complete: (preparedSession, run) =>
      completeChatReplyRegeneration(command, preparedSession, replaced, dependencies, run),
    prepare: async () => sessionForPrompt,
  });
}
