import type { ChatCompletionRequest } from '../../../application/chat-completion-client.js';
import type { ProviderRequestBody } from '../chat-dialect.js';
import { isOpenAiReasoningModel } from './reasoning-model.js';

function buildMessagePayload(message: ChatCompletionRequest['messages'][number]) {
  if (!message.images || message.images.length === 0) {
    return { content: message.content, role: message.role };
  }

  return {
    content: [
      ...(message.content.trim().length > 0 ? [{ text: message.content, type: 'text' as const }] : []),
      ...message.images.map((url) => ({ image_url: { url }, type: 'image_url' as const })),
    ],
    role: message.role,
  };
}

function buildCommonFields(request: ChatCompletionRequest) {
  return {
    model: request.endpoint.model,
    messages: request.messages.map(buildMessagePayload),
    stream: Boolean(request.onDelta),
  };
}

function buildCloudSampling({ endpoint, sampling }: ChatCompletionRequest) {
  return isOpenAiReasoningModel(endpoint.model)
    ? {}
    : {
        presence_penalty: sampling.presencePenalty,
        temperature: sampling.temperature,
        top_p: sampling.topP,
      };
}

export function buildOpenAiHeaders(apiKey: string | null): Record<string, string> {
  return {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

export function buildOpenAiCompatibleBody(request: ChatCompletionRequest): ProviderRequestBody {
  const { maxTokens, sampling, serverExtensions } = request;

  return {
    ...serverExtensions,
    ...buildCommonFields(request),
    ...(maxTokens === null ? {} : { max_tokens: maxTokens }),
    min_p: sampling.minP,
    presence_penalty: sampling.presencePenalty,
    rep_pen: sampling.repeatPenalty,
    rep_pen_range: sampling.repeatPenaltyRange,
    temperature: sampling.temperature,
    top_k: sampling.topK,
    top_p: sampling.topP,
  };
}

export function buildOpenAiCloudBody(request: ChatCompletionRequest): ProviderRequestBody {
  return {
    ...buildCommonFields(request),
    ...(request.onDelta ? { stream_options: { include_usage: true } } : {}),
    ...(request.maxTokens === null ? {} : { max_completion_tokens: request.maxTokens }),
    ...buildCloudSampling(request),
  };
}
