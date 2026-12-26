import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';
import type {
  ChatReplyGenerationResponse,
  ContinueChatReplyCommand,
  PromptMissingReferences,
  StartChatReplyCommand,
} from '@immersion/contracts/generation';
import type { ResponseLanguage, SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { ReplyChannel } from '@immersion/domain/generation';
import { InvalidPromptTemplateError } from '@immersion/domain/prompting';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import {
  attachmentRecordOf,
  ChatTranscriptChangedError,
  toChatMessageAttachmentDto,
  transcriptPreconditionOf,
} from '../../chats/index.js';
import {
  type ChatReplyGenerationPlan,
  describeInvalidPromptTemplate,
  type TokenCounter,
} from '../../prompting/index.js';
import { GenerationProviderUnavailableError } from '../../providers/index.js';
import { assertPromptFitsContext } from './assert-prompt-fits-context.js';
import { attachPromptImages } from './attach-prompt-images.js';
import type { ChatCompletionClient, ChatCompletionEndpoint, ChatCompletionResponse } from './chat-completion-client.js';
import {
  ChatReplyGenerationFailedError,
  NothingToAnswerError,
  NothingToContinueError,
  PromptExceedsContextError,
  ProviderGenerationError,
} from './generation-errors.js';
import type {
  AssistantRepliesReplacement,
  AssistantReply,
  ChatSessionPort,
  GenerationOptions,
  GenerationSettingsSource,
  PromptPlanPort,
  ProviderEndpointResolver,
} from './generation-ports.js';
import { warnAboutMissingReferences } from './warn-about-missing-references.js';
import type { WorldNotesUpdater } from './world-notes-updater.js';

export interface ChatReplyGenerationDependencies {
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
  commit<T>(persist: () => Promise<T>): Promise<T>;
  readonly logger: LogPort;
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly providers: ProviderEndpointResolver;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
  readonly worldNotes: Pick<WorldNotesUpdater, 'scheduleUpdate'>;
}

export interface FittingChatReplyDependencies {
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly providers: ProviderEndpointResolver;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
}

export interface ChatReplyGenerationOptions extends GenerationOptions {
  readonly onDelta?: ((delta: string, channel: ReplyChannel) => void) | undefined;
}

const REPLY_NOT_SAVED_MESSAGE = 'Чат изменился во время генерации — ответ не был сохранён.';

const CONTINUATION_NOT_SAVED_MESSAGE = 'Чат изменился во время генерации — продолжение не было сохранено.';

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

function mapChatReplyGenerationError(error: unknown, session: ChatSessionDto): unknown {
  if (error instanceof GenerationProviderUnavailableError) {
    return new ChatReplyGenerationFailedError(409, 'generation_provider_unavailable', error.message, session);
  }

  if (error instanceof InvalidPromptTemplateError) {
    const message = describeInvalidPromptTemplate(error);

    return new ChatReplyGenerationFailedError(422, 'invalid_prompt_template', message, session, error.message);
  }

  if (error instanceof PromptExceedsContextError) {
    return new ChatReplyGenerationFailedError(409, 'prompt_exceeds_context', error.message, session);
  }

  if (error instanceof ProviderGenerationError) {
    return new ChatReplyGenerationFailedError(502, 'provider_generation_failed', error.message, session);
  }

  return error;
}

export interface FittingChatReplyPlan {
  endpoint: ChatCompletionEndpoint;
  generationPlan: ChatReplyGenerationPlan;
  missingReferences: PromptMissingReferences;
  settings: SettingsOverviewResponse;
}

export interface FittingChatReplyOptions {
  readonly buildTrailingInstruction?: ((settings: SettingsOverviewResponse) => string) | undefined;
  readonly signal?: AbortSignal | undefined;
}

export async function planFittingChatReply(
  session: ChatSessionDto,
  dependencies: FittingChatReplyDependencies,
  { buildTrailingInstruction, signal }: FittingChatReplyOptions = {},
): Promise<FittingChatReplyPlan> {
  const endpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const settings = dependencies.settings.getSettingsOverview();
  const promptContext = await dependencies.prompting.loadChatPromptContext(session);
  const generationPlan = await dependencies.prompting.resolveChatReplyGenerationPlan({
    providerContextSize: endpoint.contextSize,
    providerModelName: endpoint.model,
    session,
    settings,
    signal,
    subject: promptContext.subject,
    tokenCounter: dependencies.tokenCounter,
    trailingUserInstruction: buildTrailingInstruction ? buildTrailingInstruction(settings) : null,
    triggeredLorebooks: promptContext.triggeredLorebooks,
  });
  assertPromptFitsContext(generationPlan);

  return { endpoint, generationPlan, missingReferences: promptContext.missingReferences, settings };
}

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
  options: ChatReplyGenerationOptions,
  buildTrailingInstruction?: (settings: SettingsOverviewResponse) => string,
): Promise<ChatCompletionResponse> {
  try {
    options.signal?.throwIfAborted();

    const { endpoint, generationPlan, missingReferences, settings } = await planFittingChatReply(
      session,
      dependencies,
      { buildTrailingInstruction, signal: options.signal },
    );
    warnAboutMissingReferences(session.chat.id, missingReferences, dependencies.logger);
    const messages = await attachPromptImages(
      session.chat.id,
      generationPlan.providerRequest.messages,
      dependencies.chats,
      options,
    );
    const streamingDelta = settings.profile.streamingEnabled ? options.onDelta : undefined;
    const completion = await dependencies.chatCompletionClient.completeChat({
      endpoint,
      maxTokens: generationPlan.providerRequest.maxTokens,
      messages,
      ...(streamingDelta ? { onDelta: streamingDelta } : {}),
      sampling: generationPlan.providerRequest.sampling,
      signal: options.signal,
    });

    options.signal?.throwIfAborted();

    return completion;
  } catch (error) {
    throw mapChatReplyGenerationError(error, session);
  }
}

async function saveOntoTranscriptRead(
  session: ChatSessionDto,
  notSavedMessage: string,
  save: () => Promise<ChatSessionDto>,
): Promise<ChatSessionDto> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof ChatTranscriptChangedError) {
      throw new ChatReplyGenerationFailedError(409, 'chat_changed_during_generation', notSavedMessage, session);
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
  options: ChatReplyGenerationOptions = {},
): Promise<ChatReplyGenerationResponse> {
  const completion = await runChatCompletionForSession(sessionAfterUserMessage, dependencies, options);
  const sessionAfterGeneratedExchange = await saveOntoTranscriptRead(
    sessionAfterUserMessage,
    REPLY_NOT_SAVED_MESSAGE,
    () =>
      dependencies.commit(() =>
        dependencies.chats.appendChatMessages(
          command.chatId,
          [{ ...assistantReplyOf(completion, dependencies), role: 'assistant' }],
          { expected: transcriptPreconditionOf(sessionAfterUserMessage.messages) },
        ),
      ),
  );
  scheduleWorldNotesUpdate(sessionAfterGeneratedExchange, dependencies);

  return {
    session: sessionAfterGeneratedExchange,
  };
}

export async function completeChatReplyRegeneration(
  command: Pick<StartChatReplyCommand, 'chatId'>,
  sessionForPrompt: ChatSessionDto,
  replaced: Omit<AssistantRepliesReplacement, 'reply'>,
  dependencies: ChatReplyGenerationDependencies,
  options: ChatReplyGenerationOptions = {},
): Promise<ChatReplyGenerationResponse> {
  const completion = await runChatCompletionForSession(sessionForPrompt, dependencies, options);
  const sessionAfterRegeneration = await saveOntoTranscriptRead(sessionForPrompt, REPLY_NOT_SAVED_MESSAGE, () =>
    dependencies.commit(() =>
      dependencies.chats.replaceTrailingAssistantMessages(command.chatId, {
        ...replaced,
        reply: assistantReplyOf(completion, dependencies),
      }),
    ),
  );
  scheduleWorldNotesUpdate(sessionAfterRegeneration, dependencies);

  return {
    session: sessionAfterRegeneration,
  };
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
  options: ChatReplyGenerationOptions = {},
): Promise<ChatReplyGenerationResponse> {
  const lastMessage = getContinuableAssistantMessage(command.chatId, session);
  const continuationResponse = await runChatCompletionForSession(
    session,
    dependencies,
    options,
    (settings) => `${CONTINUE_REPLY_INSTRUCTION} ${CONTINUATION_LANGUAGE_SENTENCES[settings.profile.responseLanguage]}`,
  );

  const sessionAfterContinuation = await saveOntoTranscriptRead(session, CONTINUATION_NOT_SAVED_MESSAGE, () =>
    dependencies.commit(() =>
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

  return {
    session: sessionAfterContinuation,
  };
}
