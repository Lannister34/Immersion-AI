import { splitReply } from '@immersion/domain/generation';
import type {
  ChatCompletionFinishReason,
  ChatCompletionResponse,
  ChatCompletionUsage,
} from '../../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../../application/generation-errors.js';
import { parseStreamFrame } from '../parse-stream-frame.js';
import type { ProviderStreamSink } from '../reply-reader.js';
import type { ServerSentEvent } from '../sse-event-reader.js';
import { unreadableProviderReply } from '../unreadable-provider-reply.js';
import {
  LlamaServerStreamErrorFieldSchema,
  type OpenAiChatCompletionReply,
  OpenAiChatCompletionReplySchema,
  OpenAiStreamChunkSchema,
  OpenAiStreamErrorSchema,
  type OpenAiUsage,
} from './response-wire.js';

const OPENAI_FINISH_REASONS: ReadonlyMap<string, ChatCompletionFinishReason> = new Map([
  ['content_filter', 'content_filter'],
  ['length', 'length'],
  ['stop', 'stop'],
]);
const OPENAI_STREAM_END = '[DONE]';
const LLAMA_SERVER_ERROR_FIELD = 'error';
const STREAM_ERROR_FALLBACK_MESSAGE = 'Provider stream reported an error.';

function toFinishReason(finishReason: string | null | undefined): ChatCompletionFinishReason | null {
  return OPENAI_FINISH_REASONS.get(finishReason ?? '') ?? null;
}

function toUsage(usage: OpenAiUsage): ChatCompletionUsage {
  return { completionTokens: usage.completion_tokens, promptTokens: usage.prompt_tokens };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function llamaServerErrorMessage(fieldValue: string): string {
  const parsed = LlamaServerStreamErrorFieldSchema.safeParse(parseJson(fieldValue));
  const message = parsed.success ? parsed.data.message : fieldValue;

  return message.trim() || STREAM_ERROR_FALLBACK_MESSAGE;
}

function providerStreamError(explanation: string): ProviderGenerationError {
  return new ProviderGenerationError(STREAM_ERROR_FALLBACK_MESSAGE, { explanation });
}

export function readOpenAiStreamEvent(event: ServerSentEvent, sink: ProviderStreamSink): void {
  const llamaServerError = event.fields.get(LLAMA_SERVER_ERROR_FIELD);

  if (llamaServerError !== undefined) {
    throw providerStreamError(llamaServerErrorMessage(llamaServerError));
  }

  if (event.data === '') {
    return;
  }

  if (event.data.trim() === OPENAI_STREAM_END) {
    sink.completed();
    return;
  }

  const chunk = parseStreamFrame(event.data);
  const streamError = OpenAiStreamErrorSchema.safeParse(chunk);

  if (streamError.success) {
    const { error } = streamError.data;

    throw providerStreamError((typeof error === 'string' ? error : error.message) || STREAM_ERROR_FALLBACK_MESSAGE);
  }

  const parsed = OpenAiStreamChunkSchema.safeParse(chunk);

  if (!parsed.success) {
    return;
  }

  const choice = parsed.data.choices[0];
  const delta = choice?.delta;
  const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning ?? '';

  if (reasoningDelta.length > 0) {
    sink.reasoning(reasoningDelta);
  }

  const contentDelta = delta?.content ?? '';

  if (contentDelta.length > 0) {
    sink.reply(contentDelta);
  }

  const finishReason = toFinishReason(choice?.finish_reason);

  if (finishReason !== null) {
    sink.finishReason(finishReason);
  }

  if (parsed.data.usage) {
    sink.usage(toUsage(parsed.data.usage));
  }

  if (choice?.finish_reason !== null && choice?.finish_reason !== undefined) {
    sink.completed();
  }
}

export async function readOpenAiJsonReply(response: Response): Promise<ChatCompletionResponse> {
  const responseText = await response.text();
  let payload: OpenAiChatCompletionReply;

  try {
    payload = OpenAiChatCompletionReplySchema.parse(JSON.parse(responseText));
  } catch (error) {
    throw unreadableProviderReply('Provider returned an invalid response', error);
  }

  const choice = payload.choices[0];
  const message = choice?.message;
  const split = splitReply(message?.content ?? '');
  const reasoning = [message?.reasoning_content ?? message?.reasoning ?? '', split.reasoning]
    .filter((part) => part.trim().length > 0)
    .join('\n\n')
    .trim();

  return {
    content: split.content,
    finishReason: toFinishReason(choice?.finish_reason),
    reasoning,
    usage: payload.usage ? toUsage(payload.usage) : null,
  };
}
