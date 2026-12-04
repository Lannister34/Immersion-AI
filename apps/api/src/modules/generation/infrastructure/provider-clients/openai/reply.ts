import { splitReply } from '@immersion/domain/generation';
import type { ChatCompletionResponse } from '../../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../../application/generation-errors.js';
import { parseStreamFrame } from '../parse-stream-frame.js';
import type { ProviderStreamSink } from '../reply-reader.js';
import type { ServerSentEvent } from '../sse-event-reader.js';
import {
  LlamaServerStreamErrorFieldSchema,
  type OpenAiChatCompletionReply,
  OpenAiChatCompletionReplySchema,
  OpenAiStreamChunkSchema,
  OpenAiStreamErrorSchema,
} from './response-wire.js';

const OPENAI_TOKEN_LIMIT_FINISH_REASON = 'length';
const OPENAI_STREAM_END = '[DONE]';
const LLAMA_SERVER_ERROR_FIELD = 'error';
const STREAM_ERROR_FALLBACK_MESSAGE = 'Provider stream reported an error.';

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

export function readOpenAiStreamEvent(event: ServerSentEvent, sink: ProviderStreamSink): void {
  const llamaServerError = event.fields.get(LLAMA_SERVER_ERROR_FIELD);

  if (llamaServerError !== undefined) {
    throw new ProviderGenerationError(llamaServerErrorMessage(llamaServerError));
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

    throw new ProviderGenerationError(
      (typeof error === 'string' ? error : error.message) || STREAM_ERROR_FALLBACK_MESSAGE,
    );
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

  if (choice?.finish_reason === OPENAI_TOKEN_LIMIT_FINISH_REASON) {
    sink.stoppedAtTokenLimit();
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
    throw new ProviderGenerationError(
      error instanceof Error
        ? `Provider returned an invalid response: ${error.message}`
        : 'Provider returned an invalid response.',
    );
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
    reasoning,
    stoppedAtTokenLimit: choice?.finish_reason === OPENAI_TOKEN_LIMIT_FINISH_REASON,
  };
}
