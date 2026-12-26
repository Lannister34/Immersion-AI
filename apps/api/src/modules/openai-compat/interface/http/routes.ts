import { randomUUID } from 'node:crypto';

import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';

import type { Clock } from '../../../../platform/clock/clock.js';
import {
  clientDisconnectSignal,
  handledAsClientDisconnect,
} from '../../../../platform/http/client-disconnect-signal.js';
import { discardRequestBody } from '../../../../platform/http/discard-request-body.js';
import { parseRequest } from '../../../../platform/http/parse-request.js';
import { installNotFoundHandler, installProblemHandler } from '../../../../platform/http/problem-handler.js';
import { openSseStream, type SseStream } from '../../../../platform/http/sse-stream.js';
import type { ChatCompletionUsage } from '../../../generation/index.js';
import { GenerationProviderUnavailableError } from '../../../providers/index.js';
import {
  createOpenAiChatCompletion,
  type OpenAiChatCompletionDependencies,
  type OpenAiChatCompletionResult,
} from '../../application/create-chat-completion.js';
import type { OpenAiCompatProvidersPort } from '../../application/openai-compat-ports.js';
import { OpenAiChatCompletionRequestSchema } from '../../domain/openai-chat-completion-request-schema.js';
import type {
  OpenAiChatCompletionChunk,
  OpenAiChatCompletionDelta,
  OpenAiChatCompletionResponse,
  OpenAiFinishReason,
  OpenAiUsage,
} from '../../domain/openai-chat-completion-response-schema.js';
import type { OpenAiModelList } from '../../domain/openai-model-list-schema.js';
import { requestsStreamUsage } from '../../domain/requests-stream-usage.js';
import { createOpenAiCompatProblems, toUnexpectedOpenAiProblem } from './openai-compat-problems.js';
import { type OpenAiErrorEnvelope, toOpenAiErrorEnvelope } from './openai-error-envelope.js';

const BYTES_PER_MEBIBYTE = 1024 * 1024;
const BODY_TOO_LARGE_STATUS = 413;
const REFUSED_BODY_SILENCE_MS = 10_000;

export interface OpenAiCompatRoutesDependencies extends OpenAiChatCompletionDependencies {
  readonly providers: OpenAiCompatProvidersPort;
  readonly clock: Clock;
  readonly chatCompletionsBodyLimitMebibytes: number;
}

interface CompletionIdentity {
  created: number;
  id: string;
}

function toUsage({ completionTokens, promptTokens }: ChatCompletionUsage): OpenAiUsage {
  return {
    completion_tokens: completionTokens,
    prompt_tokens: promptTokens,
    total_tokens: promptTokens + completionTokens,
  };
}

function toChatCompletionResponse(
  result: OpenAiChatCompletionResult,
  identity: CompletionIdentity,
): OpenAiChatCompletionResponse {
  return {
    choices: [
      {
        finish_reason: result.finishReason,
        index: 0,
        message: {
          content: result.content,
          ...(result.reasoning ? { reasoning_content: result.reasoning } : {}),
          role: 'assistant',
        },
      },
    ],
    created: identity.created,
    id: identity.id,
    model: result.model,
    object: 'chat.completion',
    usage: toUsage(result.usage),
  };
}

function toChatCompletionChunk(
  identity: CompletionIdentity,
  model: string,
  delta: OpenAiChatCompletionDelta,
  finishReason: OpenAiFinishReason | null,
): OpenAiChatCompletionChunk {
  return {
    choices: [{ delta, finish_reason: finishReason, index: 0 }],
    created: identity.created,
    id: identity.id,
    model,
    object: 'chat.completion.chunk',
  };
}

function toUsageChunk(identity: CompletionIdentity, result: OpenAiChatCompletionResult): OpenAiChatCompletionChunk {
  return {
    choices: [],
    created: identity.created,
    id: identity.id,
    model: result.model,
    object: 'chat.completion.chunk',
    usage: toUsage(result.usage),
  };
}

function sendPayload(stream: SseStream, payload: OpenAiChatCompletionChunk | OpenAiErrorEnvelope) {
  stream.send({ data: JSON.stringify(payload) });
}

async function findConfiguredModel(providers: OpenAiCompatProvidersPort): Promise<string | null> {
  try {
    return (await providers.resolveGenerationProviderEndpoint()).model;
  } catch (error) {
    if (error instanceof GenerationProviderUnavailableError) {
      return null;
    }

    throw error;
  }
}

function unixSecondsOf(clock: Clock): number {
  return Math.floor(clock.now().getTime() / 1000);
}

async function finishRefusedUpload(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (reply.statusCode === BODY_TOO_LARGE_STATUS) {
    await discardRequestBody(request.raw, {
      signal: clientDisconnectSignal(reply.raw),
      silenceTimeoutMs: REFUSED_BODY_SILENCE_MS,
    });
  }
}

export function createOpenAiCompatRoutes(dependencies: OpenAiCompatRoutesDependencies): FastifyPluginAsync {
  const { chatCompletionsBodyLimitMebibytes, clock, providers } = dependencies;
  const bodyLimit = chatCompletionsBodyLimitMebibytes * BYTES_PER_MEBIBYTE;
  const problems = createOpenAiCompatProblems({ chatCompletionsBodyLimitMebibytes });

  return async (app) => {
    installProblemHandler(app, {
      render: toOpenAiErrorEnvelope,
      renderUnexpected: toUnexpectedOpenAiProblem,
      table: problems,
    });
    installNotFoundHandler(app, toOpenAiErrorEnvelope);

    app.get('/models', async () => {
      const created = unixSecondsOf(clock);
      const connection = await providers.testConnection();
      const models = connection.models.map((model) => model.id);

      if (models.length === 0) {
        const configuredModel = await findConfiguredModel(providers);

        if (configuredModel !== null) {
          models.push(configuredModel);
        }
      }

      return {
        data: models.map((id) => ({ created, id, object: 'model', owned_by: 'immersion' })),
        object: 'list',
      } satisfies OpenAiModelList;
    });

    app.post('/chat/completions', { bodyLimit, onSend: finishRefusedUpload }, async (request, reply) => {
      const identity: CompletionIdentity = { created: unixSecondsOf(clock), id: `chatcmpl-${randomUUID()}` };
      const command = parseRequest(OpenAiChatCompletionRequestSchema, request.body);
      const signal = clientDisconnectSignal(reply.raw);

      if (!command.stream) {
        const result = await createOpenAiChatCompletion(command, dependencies, { signal });

        return toChatCompletionResponse(result, identity);
      }

      const opened: { stream?: SseStream } = {};
      let deltaCount = 0;

      const sendChunk = (
        stream: SseStream,
        model: string,
        delta: OpenAiChatCompletionDelta,
        finishReason: OpenAiFinishReason | null = null,
      ) => {
        sendPayload(stream, toChatCompletionChunk(identity, model, delta, finishReason));
      };

      const ensureStream = (model: string): SseStream => {
        if (opened.stream === undefined) {
          opened.stream = openSseStream(reply, { heartbeatMs: null });
          sendChunk(opened.stream, model, { content: '', role: 'assistant' });
        }

        return opened.stream;
      };

      try {
        const result = await createOpenAiChatCompletion(command, dependencies, {
          onDelta: (delta, channel, model) => {
            if (signal.aborted) {
              return;
            }

            const stream = ensureStream(model);
            deltaCount += 1;
            sendChunk(stream, model, channel === 'reasoning' ? { reasoning_content: delta } : { content: delta });
          },
          signal,
        });

        const stream = ensureStream(result.model);

        if (deltaCount === 0 && result.reasoning) {
          sendChunk(stream, result.model, { reasoning_content: result.reasoning });
        }

        if (deltaCount === 0 && result.content) {
          sendChunk(stream, result.model, { content: result.content });
        }

        sendChunk(stream, result.model, {}, result.finishReason);

        if (requestsStreamUsage(command)) {
          sendPayload(stream, toUsageChunk(identity, result));
        }
      } catch (error) {
        if (opened.stream === undefined) {
          throw error;
        }

        if (!handledAsClientDisconnect(error, reply)) {
          request.log.error({ err: error }, 'OpenAI-compatible chat completion failed after its stream opened');
          sendPayload(opened.stream, toOpenAiErrorEnvelope(problems.map(error) ?? toUnexpectedOpenAiProblem(error)));
        }
      } finally {
        opened.stream?.send({ data: '[DONE]' });
        opened.stream?.close();
      }

      return reply;
    });
  };
}
