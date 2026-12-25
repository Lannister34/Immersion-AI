import type {
  ChatCompletionMessage,
  ChatCompletionMessagePart,
  ChatCompletionRequest,
} from '../../../application/chat-completion-client.js';
import type { ProviderRequestBody } from '../chat-dialect.js';
import { joinNeighbouringTexts } from '../join-neighbouring-texts.js';
import { isOpenAiReasoningModel } from './reasoning-model.js';

function buildContentPart(part: ChatCompletionMessagePart) {
  return part.type === 'image'
    ? { image_url: { url: part.url }, type: 'image_url' as const }
    : { text: part.text, type: 'text' as const };
}

function buildMessagePayload({ parts, role }: ChatCompletionMessage) {
  const joined = joinNeighbouringTexts(parts);
  const [first] = joined;

  if (first?.type === 'text' && joined.length === 1) {
    return { content: first.text, role };
  }

  return { content: joined.map(buildContentPart), role };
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
