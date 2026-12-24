import { createReplySplitter, type ReplyChannel, type ReplyChunk } from '@immersion/domain/generation';

import type {
  ChatCompletionFinishReason,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionUsage,
} from '../../application/chat-completion-client.js';
import {
  ProviderGenerationError,
  ProviderReplyTruncatedError,
  ProviderStreamIncompleteError,
} from '../../application/generation-errors.js';
import { isAbortError } from './http.js';
import { transportTimeoutMessage } from './provider-request-failure.js';
import { readSseEvents, type ServerSentEvent } from './sse-event-reader.js';

export interface ProviderStreamSink {
  reasoning(text: string): void;
  reply(text: string): void;
  finishReason(reason: ChatCompletionFinishReason): void;
  usage(counts: Partial<ChatCompletionUsage>): void;
  completed(): void;
}

export type ProviderStreamEventHandler = (event: ServerSentEvent, sink: ProviderStreamSink) => void;

export interface ProviderReplyReaders {
  readJson(response: Response): Promise<ChatCompletionResponse>;
  readStreamEvent: ProviderStreamEventHandler;
}

function completeUsage({ completionTokens, promptTokens }: Partial<ChatCompletionUsage>): ChatCompletionUsage | null {
  return completionTokens === undefined || promptTokens === undefined ? null : { completionTokens, promptTokens };
}

async function readProviderStream(
  response: Response,
  onDelta: (delta: string, channel: ReplyChannel) => void,
  handleEvent: ProviderStreamEventHandler,
): Promise<ChatCompletionResponse> {
  const body = response.body;

  if (!body) {
    throw new ProviderGenerationError('Provider returned an empty stream.');
  }

  const splitter = createReplySplitter();
  const collected: Record<ReplyChannel, string> = { reasoning: '', reply: '' };
  let finishReason: ChatCompletionFinishReason | null = null;
  let usage: Partial<ChatCompletionUsage> = {};
  let completed = false;

  const emit = (chunks: ReplyChunk[]) => {
    for (const chunk of chunks) {
      collected[chunk.channel] += chunk.text;
      onDelta(chunk.text, chunk.channel);
    }
  };

  const sink: ProviderStreamSink = {
    reasoning: (text) => emit([{ channel: 'reasoning', text }]),
    reply: (text) => emit(splitter.push(text)),
    finishReason: (reason) => {
      finishReason ??= reason;
    },
    usage: (counts) => {
      usage = { ...usage, ...counts };
    },
    completed: () => {
      completed = true;
    },
  };

  for await (const event of readSseEvents(body)) {
    handleEvent(event, sink);
  }

  if (!completed) {
    throw new ProviderStreamIncompleteError();
  }

  emit(splitter.flush());

  return {
    content: collected.reply.trim(),
    finishReason,
    reasoning: collected.reasoning.trim(),
    usage: completeUsage(usage),
  };
}

async function readStreamedReply(
  response: Response,
  request: ChatCompletionRequest,
  onDelta: (delta: string, channel: ReplyChannel) => void,
  handleEvent: ProviderStreamEventHandler,
): Promise<ChatCompletionResponse> {
  try {
    return await readProviderStream(response, onDelta, handleEvent);
  } catch (error) {
    request.signal?.throwIfAborted();

    if (isAbortError(error) || error instanceof ProviderGenerationError) {
      throw error;
    }

    throw new ProviderGenerationError(
      transportTimeoutMessage(error) ??
        (error instanceof Error ? `Provider stream failed: ${error.message}` : 'Provider stream failed.'),
    );
  }
}

export async function readProviderReply(
  response: Response,
  request: ChatCompletionRequest,
  readers: ProviderReplyReaders,
): Promise<ChatCompletionResponse> {
  const isEventStream = (response.headers.get('content-type') ?? '').includes('text/event-stream');
  const completion =
    request.onDelta && isEventStream
      ? await readStreamedReply(response, request, request.onDelta, readers.readStreamEvent)
      : await readers.readJson(response);
  const isDisallowedEmpty = !completion.content && !request.allowEmptyContent;

  if (completion.finishReason === 'length' && (isDisallowedEmpty || request.requireCompleteReply)) {
    throw new ProviderReplyTruncatedError();
  }

  if (isDisallowedEmpty) {
    throw new ProviderGenerationError('Provider returned an empty reply.');
  }

  return completion;
}
