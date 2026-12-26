import type { ChatSessionDto } from '@immersion/contracts/chats';
import type {
  AnswerChatReplyCommand,
  ContinueChatReplyCommand,
  StartChatReplyCommand,
  StartChatReplyGenerationCommand,
  StartChatReplyGenerationJobResponse,
} from '@immersion/contracts/generation';

import { ChatNotFoundError } from '../../chats/index.js';
import {
  appendUserMessageForChatReply,
  type ChatReplyGenerationDependencies,
  completeChatReplyContinuationForSession,
  completeChatReplyForSession,
  getAnswerableUserMessage,
  getContinuableAssistantMessage,
  refuseNewChatReplyThatCannotFit,
} from './chat-reply-generation.js';
import { type ChatReplyJobSpec, launchChatReplyJob } from './chat-reply-job-launcher.js';
import type { GenerationJobRegistry } from './generation-job-registry.js';

export interface StartChatReplyGenerationJobDependencies extends ChatReplyGenerationDependencies {
  readonly generationJobs: GenerationJobRegistry;
}

interface ChatReplyCommandByMode {
  readonly answer: AnswerChatReplyCommand;
  readonly continue: ContinueChatReplyCommand;
  readonly reply: StartChatReplyCommand;
}

type ChatReplyMode = StartChatReplyGenerationCommand['mode'];

type ChatReplyModes = {
  readonly [Mode in ChatReplyMode]: (
    command: ChatReplyCommandByMode[Mode],
    session: ChatSessionDto,
    dependencies: ChatReplyGenerationDependencies,
  ) => Promise<ChatReplyJobSpec>;
};

const CHAT_REPLY_MODES: ChatReplyModes = {
  answer: async (command, session, dependencies) => {
    getAnswerableUserMessage(command.chatId, session);

    return {
      chatId: command.chatId,
      complete: (preparedSession, run) => completeChatReplyForSession(command, preparedSession, dependencies, run),
      prepare: async () => session,
    };
  },
  continue: async (command, session, dependencies) => {
    getContinuableAssistantMessage(command.chatId, session);

    return {
      chatId: command.chatId,
      complete: (preparedSession, run) =>
        completeChatReplyContinuationForSession(command, preparedSession, dependencies, run),
      prepare: async () => session,
    };
  },
  reply: async (command, session, dependencies) => {
    await refuseNewChatReplyThatCannotFit(command, session, dependencies);

    return {
      chatId: command.chatId,
      complete: (preparedSession, run) => completeChatReplyForSession(command, preparedSession, dependencies, run),
      prepare: () => appendUserMessageForChatReply(command, dependencies),
    };
  },
};

function specChatReplyJob<Mode extends ChatReplyMode>(
  command: ChatReplyCommandByMode[Mode] & { readonly mode: Mode },
  session: ChatSessionDto,
  dependencies: ChatReplyGenerationDependencies,
): Promise<ChatReplyJobSpec> {
  return CHAT_REPLY_MODES[command.mode](command, session, dependencies);
}

export async function startChatReplyGenerationJob(
  command: StartChatReplyGenerationCommand,
  dependencies: StartChatReplyGenerationJobDependencies,
): Promise<StartChatReplyGenerationJobResponse> {
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  return launchChatReplyJob(dependencies.generationJobs, await specChatReplyJob(command, session, dependencies));
}
