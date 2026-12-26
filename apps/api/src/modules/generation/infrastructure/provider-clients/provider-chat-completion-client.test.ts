import type { ProviderApiKind } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { globalHttpFetch } from '../../../../platform/outbound-http/global-http-fetch.js';
import { createCapturingLogger } from '../../../../test-support/capturing-logger.js';
import { createHttpStub } from '../../../../test-support/http-stub.js';
import { anthropicMessage, openAiChatCompletion } from '../../../../test-support/provider-responses.js';
import { startRedirectingServers } from '../../../../test-support/redirecting-servers.js';
import type { ChatCompletionRequest } from '../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';
import { ProviderChatCompletionClient } from './provider-chat-completion-client.js';

function requestFor(endpoint: ChatCompletionRequest['endpoint']): ChatCompletionRequest {
  return {
    endpoint,
    maxTokens: 64,
    messages: [{ parts: [{ text: 'Привет.', type: 'text' }], role: 'user' }],
    sampling: {
      minP: 0,
      presencePenalty: 0,
      repeatPenalty: 1,
      repeatPenaltyRange: 0,
      temperature: 1,
      topK: 0,
      topP: 1,
    },
  };
}

describe('ProviderChatCompletionClient', () => {
  it.each<[string, ProviderApiKind, number | null]>([
    ['an OpenAI-compatible request', 'openai-compatible', 64],
    ['an Anthropic request', 'anthropic', 64],
    ['the Anthropic model lookup', 'anthropic', null],
  ])('reports %s of a caller already gone as its abort, since fetch refuses an address with a password before it looks at the signal', async (_name, apiKind, maxTokens) => {
    const reason = new DOMException('Клиент ушёл.', 'AbortError');
    const client = new ProviderChatCompletionClient({ httpFetch: fetch, logger: createCapturingLogger().logger });
    const request = requestFor({
      apiKey: null,
      apiKind,
      baseUrl: 'http://writer:hunter2@127.0.0.1:5001/v1',
      contextSize: null,
      model: 'local-model',
    });

    await expect(client.completeChat({ ...request, maxTokens, signal: AbortSignal.abort(reason) })).rejects.toBe(
      reason,
    );
  });

  it('picks the dialect per request, so one client follows a provider switch between generations', async () => {
    const http = createHttpStub();
    http.on('POST', 'https://api.anthropic.com/v1/messages', () => anthropicMessage('Claude.'));
    http.on('POST', 'http://127.0.0.1:5001/v1/chat/completions', () => openAiChatCompletion('Local.'));
    const client = new ProviderChatCompletionClient({ httpFetch: http.fetch, logger: createCapturingLogger().logger });

    const anthropicReply = await client.completeChat(
      requestFor({
        apiKey: 'sk-ant-test',
        apiKind: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        contextSize: null,
        model: 'claude-sonnet-4-5',
      }),
    );
    const localReply = await client.completeChat(
      requestFor({
        apiKey: null,
        apiKind: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:5001',
        contextSize: null,
        model: 'local-model',
      }),
    );

    expect(http.requestLines()).toEqual([
      'POST https://api.anthropic.com/v1/messages',
      'POST http://127.0.0.1:5001/v1/chat/completions',
    ]);
    expect([anthropicReply.content, localReply.content]).toEqual(['Claude.', 'Local.']);
  });

  it.each<[ProviderApiKind, string]>([
    ['anthropic', '/v1/messages'],
    ['openai-cloud', '/v1/chat/completions'],
    ['openai-compatible', '/v1/chat/completions'],
  ])('refuses a redirect from the %s provider, so its key never reaches the redirect target', async (apiKind, path) => {
    const servers = await startRedirectingServers();
    const client = new ProviderChatCompletionClient({
      httpFetch: globalHttpFetch,
      logger: createCapturingLogger().logger,
    });

    const failure = await client
      .completeChat(
        requestFor({
          apiKey: 'sk-canary-generation',
          apiKind,
          baseUrl: `${servers.redirectingOrigin}/v1`,
          contextSize: null,
          model: 'model',
        }),
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProviderGenerationError);
    expect(failure).toMatchObject({
      explanation: expect.stringContaining(`HTTP 307 на ${servers.collectorOrigin}${path}`),
    });
    const keyHeaders = servers.redirected.map(
      (request) => request.headers['x-api-key'] ?? request.headers.authorization,
    );
    expect(keyHeaders).toEqual([apiKind === 'anthropic' ? 'sk-canary-generation' : 'Bearer sk-canary-generation']);
    expect(servers.collected).toEqual([]);
  });

  it.each<[ProviderApiKind, string]>([
    ['anthropic', 'http://127.0.0.1:5001/v1/messages'],
    ['openai-cloud', 'http://127.0.0.1:5001/v1/chat/completions'],
    ['openai-compatible', 'http://127.0.0.1:5001/v1/chat/completions'],
  ])('reports ECONNREFUSED and the origin instead of "fetch failed" for %s, and keeps the network error as the cause', async (apiKind, url) => {
    const http = createHttpStub();
    const refused = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5001'), { code: 'ECONNREFUSED' }),
    });
    http.on('POST', url, () => Promise.reject(refused));
    const client = new ProviderChatCompletionClient({
      httpFetch: http.fetch,
      logger: createCapturingLogger().logger,
    });

    const failure = await client
      .completeChat(
        requestFor({
          apiKey: null,
          apiKind,
          baseUrl: 'http://127.0.0.1:5001/v1',
          contextSize: null,
          model: 'model',
        }),
      )
      .catch((error: unknown) => error);

    expect(failure).toEqual(
      new ProviderGenerationError('Провайдер недоступен (ECONNREFUSED): http://127.0.0.1:5001.', { cause: refused }),
    );
    expect(failure).toHaveProperty('cause', refused);
  });

  it.each<[ProviderApiKind, string]>([
    ['anthropic', 'http://127.0.0.1:5001/v1/messages'],
    ['openai-cloud', 'http://127.0.0.1:5001/v1/chat/completions'],
    ['openai-compatible', 'http://127.0.0.1:5001/v1/chat/completions'],
  ])('reports a whole %s reply cut off in the middle as a provider failure', async (apiKind, url) => {
    const http = createHttpStub();
    http.on(
      'POST',
      url,
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new TypeError('terminated'));
            },
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"choices":[{"mess'));
            },
          }),
          { headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const client = new ProviderChatCompletionClient({
      httpFetch: http.fetch,
      logger: createCapturingLogger().logger,
    });

    const failure = await client
      .completeChat(
        requestFor({ apiKey: null, apiKind, baseUrl: 'http://127.0.0.1:5001/v1', contextSize: null, model: 'model' }),
      )
      .catch((error: unknown) => error);

    expect(failure).toEqual(new ProviderGenerationError('Provider returned an invalid response (TypeError).'));
    expect(failure).toMatchObject({ explanation: 'Provider returned an invalid response: terminated' });
  });
});
