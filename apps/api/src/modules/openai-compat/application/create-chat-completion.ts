import type { ReplyChannel } from '@immersion/domain/generation';

import type { ChatCompletionClient, ChatCompletionUsage } from '../../generation/index.js';
import type { ChatReplyPromptMessage, TokenCounter } from '../../prompting/index.js';
import { assertSupportedRequest } from '../domain/assert-supported-request.js';
import { normalizeOpenAiMessages } from '../domain/normalize-openai-messages.js';
import type { OpenAiChatCompletionRequest } from '../domain/openai-chat-completion-request-schema.js';
import type { OpenAiFinishReason } from '../domain/openai-chat-completion-response-schema.js';
import type { OpenAiCompatProvidersPort, OpenAiCompatSettingsPort } from './openai-compat-ports.js';
import { resolveFinishReason } from './resolve-finish-reason.js';

const HANDLED_REQUEST_KEYS = new Set([
  'max_completion_tokens',
  'max_tokens',
  'messages',
  'model',
  'n',
  'presence_penalty',
  'stream',
  'temperature',
  'tool_choice',
  'tools',
  'top_p',
]);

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

function toPromptMessages(request: OpenAiChatCompletionRequest): ChatReplyPromptMessage[] {
  return normalizeOpenAiMessages(request.messages).map((message) => ({
    content: message.content,
    ...(message.images.length > 0 ? { images: message.images } : {}),
    role: message.role,
  }));
}

async function countUsage(
  counter: TokenCounter,
  promptMessages: ChatReplyPromptMessage[],
  reply: string,
): Promise<ChatCompletionUsage> {
  const [promptCounts, replyCounts] = await Promise.all([
    counter.countTokens(promptMessages.map((message) => message.content)),
    counter.countTokens([reply]),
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

  const messages = toPromptMessages(request);
  const providerEndpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const requestedModel = request.model?.trim() ?? '';
  const model = PLACEHOLDER_MODEL_NAMES.has(requestedModel.toLowerCase()) ? providerEndpoint.model : requestedModel;
  const preset = dependencies.settings.resolveSamplerPresetForModel(model);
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
      minP: preset.minP,
      presencePenalty: request.presence_penalty ?? preset.presencePenalty,
      repeatPenalty: preset.repeatPenalty,
      repeatPenaltyRange: preset.repeatPenaltyRange,
      temperature: request.temperature ?? preset.temperature,
      topK: preset.topK,
      topP: request.top_p ?? preset.topP,
    },
    ...(Object.keys(serverExtensions).length > 0 ? { serverExtensions } : {}),
    signal: options.signal,
  });

  return {
    content: completion.content,
    finishReason: resolveFinishReason(completion),
    model,
    reasoning: completion.reasoning,
    usage: completion.usage ?? (await countUsage(dependencies.tokenCounter, messages, completion.content)),
  };
}
