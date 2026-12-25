import type { ChatMessageRole } from '@immersion/contracts/chats';
import type { ProviderApiKind } from '@immersion/contracts/providers';
import type { ReplyChannel } from '@immersion/domain/generation';

export interface ChatCompletionEndpoint {
  apiKey: string | null;
  apiKind: ProviderApiKind;
  baseUrl: string;
  contextSize: number | null;
  model: string;
}

export interface ChatCompletionSamplingOptions {
  minP: number;
  presencePenalty: number;
  repeatPenalty: number;
  repeatPenaltyRange: number;
  temperature: number;
  topK: number;
  topP: number;
}

export type ChatCompletionMessagePart =
  | { readonly text: string; readonly type: 'text' }
  | { readonly type: 'image'; readonly url: string };

export interface ChatCompletionMessage {
  readonly parts: readonly ChatCompletionMessagePart[];
  readonly role: ChatMessageRole;
}

export interface ChatCompletionRequest {
  allowEmptyContent?: boolean | undefined;
  endpoint: ChatCompletionEndpoint;
  maxTokens: number | null;
  messages: readonly ChatCompletionMessage[];
  onDelta?: ((delta: string, channel: ReplyChannel) => void) | undefined;
  requireCompleteReply?: boolean | undefined;
  sampling: ChatCompletionSamplingOptions;
  serverExtensions?: Record<string, unknown> | undefined;
  signal?: AbortSignal | undefined;
}

export type ChatCompletionFinishReason = 'content_filter' | 'length' | 'stop';

export interface ChatCompletionUsage {
  completionTokens: number;
  promptTokens: number;
}

export interface ChatCompletionResponse {
  content: string;
  finishReason: ChatCompletionFinishReason | null;
  reasoning: string;
  usage: ChatCompletionUsage | null;
}

export interface ChatCompletionClient {
  completeChat(request: ChatCompletionRequest): Promise<ChatCompletionResponse>;
}
