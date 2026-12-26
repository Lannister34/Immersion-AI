import type { ReplyChannel } from '@immersion/domain/generation';

import { isAbortError } from '../../../../../platform/abort-error.js';
import type {
  ChatCompletionFinishReason,
  ChatCompletionResponse,
} from '../../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../../application/generation-errors.js';
import { parseStreamFrame } from '../parse-stream-frame.js';
import type { ProviderStreamSink } from '../reply-reader.js';
import type { ServerSentEvent } from '../sse-event-reader.js';
import { unreadableProviderReply } from '../unreadable-provider-reply.js';
import {
  type AnthropicInputUsage,
  type AnthropicMessageResponse,
  AnthropicMessageResponseSchema,
  type AnthropicStreamEvent,
  AnthropicStreamEventSchema,
} from './response-wire.js';

const ANTHROPIC_STREAM_END = 'message_stop';
const PROVIDER_STREAM_ERROR_MESSAGE = 'Provider stream reported an error.';
const ANTHROPIC_STOP_REASONS: ReadonlyMap<string, ChatCompletionFinishReason> = new Map([
  ['end_turn', 'stop'],
  ['max_tokens', 'length'],
  ['model_context_window_exceeded', 'length'],
  ['refusal', 'content_filter'],
  ['stop_sequence', 'stop'],
]);

function toFinishReason(stopReason: string | null | undefined): ChatCompletionFinishReason | null {
  return ANTHROPIC_STOP_REASONS.get(stopReason ?? '') ?? null;
}

function promptTokensOf(usage: AnthropicInputUsage): number {
  return usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

function readResponseBlocks(payload: AnthropicMessageResponse): ChatCompletionResponse {
  const parts: Record<ReplyChannel, string[]> = { reasoning: [], reply: [] };

  for (const block of payload.content) {
    if (block.type === 'text' && block.text) {
      parts.reply.push(block.text);
    }

    if (block.type === 'thinking' && block.thinking) {
      parts.reasoning.push(block.thinking);
    }
  }

  return {
    content: parts.reply.join('').trim(),
    finishReason: toFinishReason(payload.stop_reason),
    reasoning: parts.reasoning.join('').trim(),
    usage: payload.usage
      ? { completionTokens: payload.usage.output_tokens, promptTokens: promptTokensOf(payload.usage) }
      : null,
  };
}

function readMessageDelta(event: AnthropicStreamEvent, sink: ProviderStreamSink): void {
  const finishReason = toFinishReason(event.delta?.stop_reason);

  if (finishReason !== null) {
    sink.finishReason(finishReason);
  }

  if (event.usage) {
    sink.usage({ completionTokens: event.usage.output_tokens });
  }
}

export function readAnthropicStreamEvent(frame: ServerSentEvent, sink: ProviderStreamSink): void {
  if (frame.data === '') {
    return;
  }

  const parsed = AnthropicStreamEventSchema.safeParse(parseStreamFrame(frame.data));

  if (!parsed.success) {
    return;
  }

  const event = parsed.data;

  if (event.type === 'error') {
    throw new ProviderGenerationError(PROVIDER_STREAM_ERROR_MESSAGE, {
      explanation: event.error?.message ?? PROVIDER_STREAM_ERROR_MESSAGE,
    });
  }

  if (event.type === ANTHROPIC_STREAM_END) {
    sink.completed();
    return;
  }

  if (event.type === 'message_start' && event.message) {
    sink.usage({ promptTokens: promptTokensOf(event.message.usage) });
  }

  if (event.type === 'message_delta') {
    readMessageDelta(event, sink);
  }

  const delta = event.type === 'content_block_delta' ? event.delta : undefined;

  if (delta?.type === 'thinking_delta' && delta.thinking) {
    sink.reasoning(delta.thinking);
  }

  if (delta?.type === 'text_delta' && delta.text) {
    sink.reply(delta.text);
  }
}

export async function readAnthropicJsonReply(response: Response): Promise<ChatCompletionResponse> {
  let payload: AnthropicMessageResponse;

  try {
    payload = AnthropicMessageResponseSchema.parse(JSON.parse(await response.text()));
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    throw unreadableProviderReply('Provider returned an invalid response', error);
  }

  return readResponseBlocks(payload);
}
