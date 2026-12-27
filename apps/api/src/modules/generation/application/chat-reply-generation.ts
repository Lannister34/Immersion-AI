import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';
import type { ContinueChatReplyCommand, StartChatReplyCommand } from '@immersion/contracts/generation';
import type { ResponseLanguage } from '@immersion/contracts/settings';

import type { Clock } from '../../../platform/clock/clock.js';
import {
  attachmentRecordOf,
  ChatTranscriptChangedError,
  toChatMessageAttachmentDto,
  transcriptPreconditionOf,
} from '../../chats/index.js';
import type { ChatCompletionClient, ChatCompletionResponse } from './chat-completion-client.js';
import {
  buildChatReplyRequest,
  type ChatReplyPlanOptions,
  type ChatReplyRequestDependencies,
  type FittingChatReplyDependencies,
  planFittingChatReply,
} from './chat-reply-request.js';
import {
  ChatChangedDuringGenerationError,
  NothingToAnswerError,
  NothingToContinueError,
  PromptExceedsContextError,
  type UnsavedGeneration,
} from './generation-errors.js';
import type { ChatReplyGenerationJobRunnerInput } from './generation-job-registry.js';
import type { AssistantRepliesReplacement, AssistantReply, ChatSessionPort } from './generation-ports.js';
import type { WorldNotesUpdater } from './world-notes-updater.js';

export interface ChatReplyGenerationDependencies extends ChatReplyRequestDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly chats: Pick<
    ChatSessionPort,
    | 'appendAssistantMessageContinuation'
    | 'appendChatMessages'
    | 'appendUserMessage'
    | 'getChatSession'
    | 'readChatAttachmentDataUrl'
    | 'replaceTrailingAssistantMessages'
  >;
  readonly clock: Clock;
  readonly worldNotes: Pick<WorldNotesUpdater, 'scheduleUpdate'>;
}

const CONTINUE_REPLY_INSTRUCTION = [
  'Continue your previous reply exactly from the point where it stops.',
  'Do not repeat or rephrase anything you already wrote, and do not add any preamble or commentary:',
  'output only the continuation text.',
].join(' ');

const CONTINUATION_LANGUAGE_SENTENCES: Record<ResponseLanguage, string> = {
  en: 'Write the continuation in English.',
  none: 'Write the continuation in the same language as your previous reply.',
  ru: 'Write the continuation in Russian.',
};

export async function assertChatReplyFitsContext(
  session: ChatSessionDto,
  dependencies: FittingChatReplyDependencies,
): Promise<void> {
  await planFittingChatReply(session, dependencies);
}

export async function refuseNewChatReplyThatCannotFit(
  command: StartChatReplyCommand,
  session: ChatSessionDto,
  dependencies: FittingChatReplyDependencies & Pick<ChatReplyGenerationDependencies, 'clock'>,
): Promise<void> {
  try {
    const pendingUserMessage: ChatMessageDto = {
      attachments: (command.attachmentIds ?? []).map((attachmentId) =>
        toChatMessageAttachmentDto(session.chat.id, attachmentRecordOf(attachmentId)),
      ),
      content: command.message,
      createdAt: dependencies.clock.now().toISOString(),
      id: `pending:${session.chat.id}`,
      reasoning: null,
      role: 'user',
      stoppedAtTokenLimit: false,
    };

    await planFittingChatReply({ ...session, messages: [...session.messages, pendingUserMessage] }, dependencies);
  } catch (error) {
    if (error instanceof PromptExceedsContextError) {
      throw error;
    }
  }
}

async function runChatCompletionForSession(
  session: ChatSessionDto,
  dependencies: ChatReplyGenerationDependencies,
  { jobId, publishDelta, signal }: ChatReplyGenerationJobRunnerInput,
  buildTrailingInstruction?: ChatReplyPlanOptions['buildTrailingInstruction'],
): Promise<ChatCompletionResponse> {
  signal.throwIfAborted();

  const request = await buildChatReplyRequest(session, dependencies, {
    buildTrailingInstruction,
    jobId,
    onDelta: publishDelta,
    signal,
  });
  const completion = await dependencies.chatCompletionClient.completeChat(request);

  signal.throwIfAborted();

  return completion;
}

async function saveOntoTranscriptRead(
  chatId: string,
  unsaved: UnsavedGeneration,
  save: () => Promise<ChatSessionDto>,
): Promise<ChatSessionDto> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof ChatTranscriptChangedError) {
      throw new ChatChangedDuringGenerationError(chatId, unsaved);
    }

    throw error;
  }
}

function assistantReplyOf(
  completion: ChatCompletionResponse,
  dependencies: Pick<ChatReplyGenerationDependencies, 'clock'>,
): AssistantReply {
  return {
    content: completion.content,
    createdAt: dependencies.clock.now().toISOString(),
    reasoning: completion.reasoning,
    stoppedAtTokenLimit: completion.finishReason === 'length',
  };
}

function scheduleWorldNotesUpdate(
  session: ChatSessionDto,
  dependencies: Pick<ChatReplyGenerationDependencies, 'worldNotes'>,
): void {
  if (session.worldNotes.enabled && session.worldNotes.behindTranscript) {
    dependencies.worldNotes.scheduleUpdate(session.chat.id);
  }
}

export async function appendUserMessageForChatReply(
  command: StartChatReplyCommand,
  dependencies: Pick<ChatReplyGenerationDependencies, 'chats' | 'clock'>,
): Promise<ChatSessionDto> {
  return dependencies.chats.appendUserMessage(command.chatId, {
    attachmentIds: command.attachmentIds ?? [],
    content: command.message,
    createdAt: dependencies.clock.now().toISOString(),
  });
}

export async function completeChatReplyForSession(
  command: Pick<StartChatReplyCommand, 'chatId'>,
  sessionAfterUserMessage: ChatSessionDto,
  dependencies: ChatReplyGenerationDependencies,
  run: ChatReplyGenerationJobRunnerInput,
): Promise<ChatSessionDto> {
  const completion = await runChatCompletionForSession(sessionAfterUserMessage, dependencies, run);
  const sessionAfterGeneratedExchange = await saveOntoTranscriptRead(command.chatId, 'reply', () =>
    run.commit(() =>
      dependencies.chats.appendChatMessages(
        command.chatId,
        [{ ...assistantReplyOf(completion, dependencies), role: 'assistant' }],
        { expected: transcriptPreconditionOf(sessionAfterUserMessage.messages) },
      ),
    ),
  );
  scheduleWorldNotesUpdate(sessionAfterGeneratedExchange, dependencies);

  return sessionAfterGeneratedExchange;
}

export async function completeChatReplyRegeneration(
  command: Pick<StartChatReplyCommand, 'chatId'>,
  sessionForPrompt: ChatSessionDto,
  replaced: Omit<AssistantRepliesReplacement, 'reply'>,
  dependencies: ChatReplyGenerationDependencies,
  run: ChatReplyGenerationJobRunnerInput,
): Promise<ChatSessionDto> {
  const completion = await runChatCompletionForSession(sessionForPrompt, dependencies, run);
  const sessionAfterRegeneration = await saveOntoTranscriptRead(command.chatId, 'reply', () =>
    run.commit(() =>
      dependencies.chats.replaceTrailingAssistantMessages(command.chatId, {
        ...replaced,
        reply: assistantReplyOf(completion, dependencies),
      }),
    ),
  );
  scheduleWorldNotesUpdate(sessionAfterRegeneration, dependencies);

  return sessionAfterRegeneration;
}

export function getAnswerableUserMessage(chatId: string, session: ChatSessionDto): ChatMessageDto {
  const lastMessage = session.messages.at(-1);

  const hasContent = (lastMessage?.content.trim().length ?? 0) > 0 || (lastMessage?.attachments.length ?? 0) > 0;

  if (!lastMessage || lastMessage.role !== 'user' || !hasContent) {
    throw new NothingToAnswerError(chatId);
  }

  return lastMessage;
}

export function getContinuableAssistantMessage(chatId: string, session: ChatSessionDto): ChatMessageDto {
  const lastMessage = session.messages.at(-1);

  if (!lastMessage || lastMessage.role !== 'assistant' || lastMessage.content.trim().length === 0) {
    throw new NothingToContinueError(chatId);
  }

  return lastMessage;
}

export async function completeChatReplyContinuationForSession(
  command: ContinueChatReplyCommand,
  session: ChatSessionDto,
  dependencies: ChatReplyGenerationDependencies,
  run: ChatReplyGenerationJobRunnerInput,
): Promise<ChatSessionDto> {
  const lastMessage = getContinuableAssistantMessage(command.chatId, session);
  const continuationResponse = await runChatCompletionForSession(
    session,
    dependencies,
    run,
    ({ settings }) =>
      `${CONTINUE_REPLY_INSTRUCTION} ${CONTINUATION_LANGUAGE_SENTENCES[settings.profile.responseLanguage]}`,
  );

  const sessionAfterContinuation = await saveOntoTranscriptRead(command.chatId, 'continuation', () =>
    run.commit(() =>
      dependencies.chats.appendAssistantMessageContinuation(command.chatId, {
        continuation: continuationResponse.content,
        expectedContentPrefix: lastMessage.content,
        expectedMessageIndex: session.messages.length,
        stoppedAtTokenLimit: continuationResponse.finishReason === 'length',
        updatedAt: dependencies.clock.now().toISOString(),
      }),
    ),
  );
  scheduleWorldNotesUpdate(sessionAfterContinuation, dependencies);

  return sessionAfterContinuation;
}
