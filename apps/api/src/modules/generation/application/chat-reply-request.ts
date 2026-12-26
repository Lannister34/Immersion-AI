import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobId, PromptMissingReferences } from '@immersion/contracts/generation';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { PromptSubject } from '@immersion/domain/prompting';

import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ChatReplyGenerationPlan, TokenCounter } from '../../prompting/index.js';
import { assertPromptFitsContext } from './assert-prompt-fits-context.js';
import { attachPromptImages } from './attach-prompt-images.js';
import type { ChatCompletionEndpoint, ChatCompletionRequest } from './chat-completion-client.js';
import type {
  ChatSessionPort,
  GenerationSettingsSource,
  PromptPlanPort,
  ProviderEndpointResolver,
} from './generation-ports.js';
import { warnAboutMissingReferences } from './warn-about-missing-references.js';

export interface ChatReplyPlanDependencies {
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
}

export interface FittingChatReplyDependencies extends ChatReplyPlanDependencies {
  readonly providers: ProviderEndpointResolver;
}

export interface ChatReplyRequestDependencies extends FittingChatReplyDependencies {
  readonly chats: Pick<ChatSessionPort, 'readChatAttachmentDataUrl'>;
  readonly logger: LogPort;
}

export interface ChatReplyPlanTarget {
  readonly contextSize: number | null;
  readonly model: string | null;
}

export interface TrailingInstructionContext {
  readonly settings: SettingsOverviewResponse;
  readonly subject: PromptSubject;
}

export interface ChatReplyPlanOptions {
  readonly buildTrailingInstruction?: ((context: TrailingInstructionContext) => string) | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ChatReplyRequestOptions extends ChatReplyPlanOptions {
  readonly jobId?: GenerationJobId | undefined;
  readonly onDelta?: ChatCompletionRequest['onDelta'];
}

export interface PlannedChatReply {
  readonly generationPlan: ChatReplyGenerationPlan;
  readonly missingReferences: PromptMissingReferences;
  readonly settings: SettingsOverviewResponse;
}

export interface FittingChatReplyPlan extends PlannedChatReply {
  readonly endpoint: ChatCompletionEndpoint;
}

export async function planChatReply(
  session: ChatSessionDto,
  target: ChatReplyPlanTarget,
  dependencies: ChatReplyPlanDependencies,
  { buildTrailingInstruction, signal }: ChatReplyPlanOptions = {},
): Promise<PlannedChatReply> {
  const settings = dependencies.settings.getSettingsOverview();
  const { missingReferences, subject, triggeredLorebooks } =
    await dependencies.prompting.loadChatPromptContext(session);
  const generationPlan = await dependencies.prompting.resolveChatReplyGenerationPlan({
    providerContextSize: target.contextSize,
    providerModelName: target.model,
    session,
    settings,
    signal,
    subject,
    tokenCounter: dependencies.tokenCounter,
    trailingUserInstruction: buildTrailingInstruction?.({ settings, subject }) ?? null,
    triggeredLorebooks,
  });

  return { generationPlan, missingReferences, settings };
}

export async function planFittingChatReply(
  session: ChatSessionDto,
  dependencies: FittingChatReplyDependencies,
  options: ChatReplyPlanOptions = {},
): Promise<FittingChatReplyPlan> {
  const endpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const planned = await planChatReply(session, endpoint, dependencies, options);
  assertPromptFitsContext(planned.generationPlan);

  return { ...planned, endpoint };
}

export async function buildChatReplyRequest(
  session: ChatSessionDto,
  dependencies: ChatReplyRequestDependencies,
  { jobId, onDelta, ...planOptions }: ChatReplyRequestOptions = {},
): Promise<ChatCompletionRequest> {
  const { signal } = planOptions;
  const { endpoint, generationPlan, missingReferences, settings } = await planFittingChatReply(
    session,
    dependencies,
    planOptions,
  );
  const { maxTokens, messages, sampling } = generationPlan.providerRequest;
  warnAboutMissingReferences({ chatId: session.chat.id, jobId }, missingReferences, dependencies.logger);

  return {
    endpoint,
    maxTokens,
    messages: await attachPromptImages(session.chat.id, messages, dependencies.chats, { signal }),
    ...(onDelta && settings.profile.streamingEnabled ? { onDelta } : {}),
    sampling,
    signal,
  };
}
