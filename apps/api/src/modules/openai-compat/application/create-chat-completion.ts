import type { ReplyChannel } from '@immersion/domain/generation';

import type { ChatCompletionClient, ChatCompletionUsage } from '../../generation/index.js';
import { type TokenCounter, type TokenCountOptions, toProviderSampling } from '../../prompting/index.js';
import { assertSupportedRequest } from '../domain/assert-supported-request.js';
import { type NormalizedOpenAiMessage, normalizeOpenAiMessages } from '../domain/normalize-openai-messages.js';
import {
  type OpenAiChatCompletionRequest,
  OpenAiChatCompletionRequestSchema,
} from '../domain/openai-chat-completion-request-schema.js';
import type { OpenAiFinishReason } from '../domain/openai-chat-completion-response-schema.js';
import type { OpenAiCompatProvidersPort, OpenAiCompatSettingsPort } from './openai-compat-ports.js';
import { resolveFinishReason } from './resolve-finish-reason.js';

const HANDLED_REQUEST_KEYS = new Set(Object.keys(OpenAiChatCompletionRequestSchema.shape));

function collectServerExtensions(request: OpenAiChatCompletionRequest): Record<string, unknown> {
  const extensions: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(request)) {
    if (!HANDLED_REQUEST_KEYS.has(key) && value !== undefined) {
      extensions[key] = value;
    }
  }

  return extensions;
}

const PLACEHOLDER_MODEL_NAMES = new Set(['', 'default', 'immersion', 'immersion-ai', 'gpt-3.5-turbo', 'gpt-4']);

export interface OpenAiChatCompletionDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly tokenCounter: TokenCounter;
  readonly providers: Pick<OpenAiCompatProvidersPort, 'resolveGenerationProviderEndpoint'>;
  readonly settings: OpenAiCompatSettingsPort;
}

export interface OpenAiChatCompletionOptions {
  readonly onDelta?: (delta: string, channel: ReplyChannel, model: string) => void;
  readonly signal?: AbortSignal;
}

export interface OpenAiChatCompletionResult {
  content: string;
  finishReason: OpenAiFinishReason;
  model: string;
  reasoning: string;
  usage: ChatCompletionUsage;
}

function textsOf(messages: readonly NormalizedOpenAiMessage[]): string[] {
  return messages.flatMap(({ parts }) => parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])));
}

async function countUsage(
  counter: TokenCounter,
  promptMessages: readonly NormalizedOpenAiMessage[],
  reply: string,
  options: TokenCountOptions,
): Promise<ChatCompletionUsage> {
  const [promptCounts, replyCounts] = await Promise.all([
    counter.countTokens(textsOf(promptMessages), options),
    counter.countTokens([reply], options),
  ]);

  return {
    completionTokens: replyCounts.counts[0] ?? 0,
    promptTokens: promptCounts.counts.reduce((total, count) => total + count, 0),
  };
}

export async function createOpenAiChatCompletion(
  request: OpenAiChatCompletionRequest,
  dependencies: OpenAiChatCompletionDependencies,
  options: OpenAiChatCompletionOptions = {},
): Promise<OpenAiChatCompletionResult> {
  assertSupportedRequest(request);

  const messages = normalizeOpenAiMessages(request.messages);
  const providerEndpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const requestedModel = request.model?.trim() ?? '';
  const model = PLACEHOLDER_MODEL_NAMES.has(requestedModel.toLowerCase()) ? providerEndpoint.model : requestedModel;
  const preset = dependencies.settings.resolveSamplerPresetForModel(model);
  const providerSampling = toProviderSampling(preset);
  const { onDelta } = options;

  const serverExtensions = collectServerExtensions(request);
  const completion = await dependencies.chatCompletionClient.completeChat({
    allowEmptyContent: true,
    endpoint: { ...providerEndpoint, model },
    maxTokens:
      request.max_completion_tokens ??
      request.max_tokens ??
      (preset.maxTokens === 'unlimited' ? null : preset.maxTokens),
    messages,
    ...(onDelta ? { onDelta: (delta: string, channel: ReplyChannel) => onDelta(delta, channel, model) } : {}),
    sampling: {
      ...providerSampling,
      presencePenalty: request.presence_penalty ?? providerSampling.presencePenalty,
      temperature: request.temperature ?? providerSampling.temperature,
      topP: request.top_p ?? providerSampling.topP,
    },
    ...(Object.keys(serverExtensions).length > 0 ? { serverExtensions } : {}),
    signal: options.signal,
  });

  return {
    content: completion.content,
    finishReason: resolveFinishReason(completion),
    model,
    reasoning: completion.reasoning,
    usage:
      completion.usage ??
      (await countUsage(dependencies.tokenCounter, messages, completion.content, { signal: options.signal })),
  };
}
