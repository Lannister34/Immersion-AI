import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type GenerateFirstMessageCommand,
  type GenerateFirstMessageResponse,
  GenerateFirstMessageResponseSchema,
} from '@immersion/contracts/generation';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { ChatNotFoundError, ChatTranscriptChangedError, transcriptPreconditionOf } from '../../chats/index.js';
import type { TokenCounter } from '../../prompting/index.js';
import { assertPromptFitsContext } from './assert-prompt-fits-context.js';
import { attachPromptImages } from './attach-prompt-images.js';
import type { ChatCompletionClient } from './chat-completion-client.js';
import { ChatNotEmptyError } from './generation-errors.js';
import type {
  ChatSessionPort,
  GenerationOptions,
  GenerationSettingsSource,
  PromptPlanPort,
  ProviderEndpointResolver,
} from './generation-ports.js';
import { buildOpeningInstruction } from './opening-instruction.js';
import { warnAboutMissingReferences } from './warn-about-missing-references.js';

export interface GenerateFirstMessageDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly chats: Pick<ChatSessionPort, 'appendChatMessages' | 'getChatSession' | 'readChatAttachmentDataUrl'>;
  readonly clock: Clock;
  readonly logger: LogPort;
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly providers: ProviderEndpointResolver;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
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

  const endpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const settings = dependencies.settings.getSettingsOverview();
  const promptContext = await dependencies.prompting.loadChatPromptContext(session);
  const generationPlan = await dependencies.prompting.resolveChatReplyGenerationPlan({
    providerContextSize: endpoint.contextSize,
    providerModelName: endpoint.model,
    session,
    settings,
    signal: options.signal,
    subject: promptContext.subject,
    tokenCounter: dependencies.tokenCounter,
    trailingUserInstruction: buildOpeningInstruction({
      responseLanguage: settings.profile.responseLanguage,
      subject: promptContext.subject,
      userName: session.userName,
    }),
    triggeredLorebooks: promptContext.triggeredLorebooks,
  });
  assertPromptFitsContext(generationPlan);
  warnAboutMissingReferences(command.chatId, promptContext.missingReferences, dependencies.logger);
  const completion = await dependencies.chatCompletionClient.completeChat({
    endpoint,
    maxTokens: generationPlan.providerRequest.maxTokens,
    messages: await attachPromptImages(
      command.chatId,
      generationPlan.providerRequest.messages,
      dependencies.chats,
      options,
    ),
    sampling: generationPlan.providerRequest.sampling,
    signal: options.signal,
  });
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
