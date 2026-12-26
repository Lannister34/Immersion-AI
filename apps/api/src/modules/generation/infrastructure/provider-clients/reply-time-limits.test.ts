import type { ProviderApiKind } from '@immersion/contracts/providers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchFailureCodeOf } from '../../../../platform/outbound-http/fetch-failure-code.js';
import { globalHttpFetch } from '../../../../platform/outbound-http/global-http-fetch.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import { createCapturingLogger } from '../../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../../test-support/deferred.js';
import { createHttpStub, type HttpStub } from '../../../../test-support/http-stub.js';
import { startLoopbackServer } from '../../../../test-support/loopback-server.js';
import { openAiChatCompletion, providerFailure } from '../../../../test-support/provider-responses.js';
import { useShortFetchTimeouts } from '../../../../test-support/short-fetch-timeouts.js';
import type { ChatCompletionRequest, ChatCompletionResponse } from '../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';
import { ProviderChatCompletionClient } from './provider-chat-completion-client.js';

const MINUTE_MS = 60_000;
const NOT_STARTED = new ProviderGenerationError(
  'Модель не начала отвечать за 10 минут, запрос прерван. Уменьшите контекст или выберите модель полегче.',
);
const NOT_WHOLE = new ProviderGenerationError(
  'Модель не прислала весь ответ за 10 минут, запрос прерван. Уменьшите лимит ответа или контекст.',
);
const STALLED = new ProviderGenerationError(
  'Модель замолчала на 5 минут посреди ответа, запрос прерван. Проверьте сервер модели и повторите.',
);

const PROVIDER_ORIGIN = 'http://127.0.0.1:5001';
const REPLY_PATHS: Readonly<Record<ProviderApiKind, string>> = {
  anthropic: '/v1/messages',
  'openai-cloud': '/v1/chat/completions',
  'openai-compatible': '/v1/chat/completions',
};
const WHOLE_REPLY_JSON = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'Ответ.' } }] });
const STREAM_END = 'data: [DONE]\n\n';

interface HeldReply {
  readonly aborted: () => boolean;
  send(text: string): void;
  end(): void;
}

function deltaFrame(content: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
}

function completeChat(
  httpFetch: HttpFetch,
  overrides: Partial<ChatCompletionRequest> = {},
  { apiKind = 'openai-compatible', origin = PROVIDER_ORIGIN }: { apiKind?: ProviderApiKind; origin?: string } = {},
): Promise<ChatCompletionResponse> {
  const completion = new ProviderChatCompletionClient({
    httpFetch,
    logger: createCapturingLogger().logger,
  }).completeChat({
    endpoint: { apiKey: null, apiKind, baseUrl: `${origin}/v1`, contextSize: null, model: 'модель' },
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
    ...overrides,
  });
  completion.catch(() => undefined);

  return completion;
}

function holdReply(http: HttpStub, contentType: string, apiKind: ProviderApiKind = 'openai-compatible'): HeldReply {
  let body: ReadableStreamDefaultController<Uint8Array> | undefined;
  let aborted = false;

  http.on(
    'POST',
    `${PROVIDER_ORIGIN}${REPLY_PATHS[apiKind]}`,
    ({ signal }) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            body = controller;
            signal?.addEventListener('abort', () => {
              aborted = true;
              controller.error(signal.reason);
            });
          },
        }),
        { headers: { 'Content-Type': contentType } },
      ),
  );

  return {
    aborted: () => aborted,
    send: (text) => body?.enqueue(new TextEncoder().encode(text)),
    end: () => body?.close(),
  };
}

function holdStream(http: HttpStub): HeldReply {
  return holdReply(http, 'text/event-stream');
}

async function settledYet(completion: Promise<unknown>): Promise<boolean> {
  let settled = false;
  const markSettled = () => {
    settled = true;
  };
  completion.then(markSettled, markSettled);
  await vi.advanceTimersByTimeAsync(0);

  return settled;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('time limits of a streamed reply', () => {
  it('gives a provider that sends no headers ten minutes, then aborts the request as not started', async () => {
    const http = createHttpStub();
    const held = http.hold('POST', `${PROVIDER_ORIGIN}/v1/chat/completions`);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });

    await vi.advanceTimersByTimeAsync(10 * MINUTE_MS - 1);
    expect(await settledYet(completion)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(completion).rejects.toEqual(NOT_STARTED);
    expect(vi.getTimerCount()).toBe(0);
    await held.aborted;
  });

  it('does not take early headers for a start: the first chunk may still come at the end of the ten minutes', async () => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });

    await vi.advanceTimersByTimeAsync(10 * MINUTE_MS - 1);
    stream.send(deltaFrame('Ответ.'));
    stream.send(STREAM_END);
    stream.end();

    expect((await completion).content).toBe('Ответ.');
  });

  it('fails as not started when nothing follows the early headers for ten minutes', async () => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });

    await vi.advanceTimersByTimeAsync(10 * MINUTE_MS);

    await expect(completion).rejects.toEqual(NOT_STARTED);
    expect(vi.getTimerCount()).toBe(0);
    expect(stream.aborted()).toBe(true);
  });

  it('lets a slow but steady stream run for longer than ten minutes', async () => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });
    await vi.advanceTimersByTimeAsync(0);

    for (const word of ['Раз ', 'два ', 'три ', 'четыре']) {
      stream.send(deltaFrame(word));
      await vi.advanceTimersByTimeAsync(5 * MINUTE_MS - 1);
    }

    stream.send(STREAM_END);
    stream.end();

    expect((await completion).content).toBe('Раз два три четыре');
  });

  it.each([
    ['a keep-alive comment', ': ping\n\n'],
    ['a part of a frame', 'data: {"cho'],
  ])('takes %s for a sign of life', async (_name, bytes) => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });
    await vi.advanceTimersByTimeAsync(0);

    stream.send(deltaFrame('Ответ.'));
    await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
    stream.send(bytes);
    await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);

    expect(await settledYet(completion)).toBe(false);
    stream.end();
  });

  it('fails as stalled five minutes after the last chunk, although the text before it was already shown', async () => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const shown: string[] = [];
    const completion = completeChat(http.fetch, { onDelta: (delta) => shown.push(delta) });
    await vi.advanceTimersByTimeAsync(0);

    stream.send(deltaFrame('Начало'));
    await vi.advanceTimersByTimeAsync(5 * MINUTE_MS - 1);
    expect(await settledYet(completion)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(completion).rejects.toEqual(STALLED);
    expect(vi.getTimerCount()).toBe(0);
    expect(shown.join('')).toBe('Начало');
    expect(stream.aborted()).toBe(true);
  });

  it('succeeds when the body ends just before the limit, even if the limit fires before the end is read', async () => {
    const http = createHttpStub();
    const stream = holdStream(http);
    const completion = completeChat(http.fetch, { onDelta: () => undefined });
    await vi.advanceTimersByTimeAsync(10 * MINUTE_MS - 1);

    stream.send(`${deltaFrame('Ответ.')}${STREAM_END}`);
    stream.end();
    vi.advanceTimersByTime(1);

    expect(stream.aborted()).toBe(true);
    expect((await completion).content).toBe('Ответ.');
  });
});

describe('time limit of a whole reply', () => {
  it.each<ProviderApiKind>([
    'anthropic',
    'openai-cloud',
    'openai-compatible',
  ])('gives a non-streaming %s reply ten minutes in all, however steadily its body arrives', async (apiKind) => {
    const http = createHttpStub();
    const body = holdReply(http, 'application/json', apiKind);
    const completion = completeChat(http.fetch, {}, { apiKind });
    await vi.advanceTimersByTimeAsync(0);

    for (let minute = 0; minute < 10; minute += 1) {
      expect(await settledYet(completion)).toBe(false);
      body.send(' ');
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
    }

    await expect(completion).rejects.toEqual(NOT_WHOLE);
    expect(vi.getTimerCount()).toBe(0);
    expect(body.aborted()).toBe(true);
  });

  it('gives a server that answers a streaming request with JSON the same ten minutes', async () => {
    const http = createHttpStub();
    const body = holdReply(http, 'application/json');
    const completion = completeChat(http.fetch, { onDelta: () => undefined });
    await vi.advanceTimersByTimeAsync(9 * MINUTE_MS);

    body.send(WHOLE_REPLY_JSON.slice(0, 10));
    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    await expect(completion).rejects.toEqual(NOT_WHOLE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts a reply that arrives at the end of the ten minutes', async () => {
    const http = createHttpStub();
    const body = holdReply(http, 'application/json');
    const completion = completeChat(http.fetch);
    await vi.advanceTimersByTimeAsync(10 * MINUTE_MS - 1);

    body.send(WHOLE_REPLY_JSON);
    body.end();

    expect((await completion).content).toBe('Ответ.');
  });
});

describe('time limits beside the caller', () => {
  it.each([
    ['text/event-stream', true],
    ['application/json', false],
  ])('reports a caller that leaves in the middle of a %s reply by its own reason, not as a timeout', async (contentType, streamed) => {
    const http = createHttpStub();
    const reply = holdReply(http, contentType);
    const caller = new AbortController();
    const completion = completeChat(http.fetch, {
      signal: caller.signal,
      ...(streamed ? { onDelta: () => undefined } : {}),
    });
    await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
    reply.send(': ping\n\n');

    caller.abort(new DOMException('Клиент ушёл.', 'AbortError'));

    await expect(completion).rejects.toBe(caller.signal.reason);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each<[string, (http: HttpStub) => void]>([
    ['a reply', (http) => http.on('POST', /./u, () => openAiChatCompletion('Ответ.'))],
    ['an HTTP error', (http) => http.on('POST', /./u, providerFailure)],
    ['a lost connection', (http) => http.on('POST', /./u, () => Promise.reject(new TypeError('fetch failed')))],
  ])('leaves no timer behind after %s', async (_name, respond) => {
    const http = createHttpStub();
    respond(http);

    await Promise.allSettled([completeChat(http.fetch, { onDelta: () => undefined })]);

    expect(http.requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps every message within the first 300 bytes of the /v1 error body, which the ComfyUI nodes show', () => {
    const envelopePrefix = '{"error":{"code":"provider_failed","message":"';

    for (const { message } of [NOT_STARTED, NOT_WHOLE, STALLED]) {
      expect(Buffer.byteLength(envelopePrefix + message)).toBeLessThanOrEqual(300);
    }
  });
});

describe('time limits over the fetch Node gives the API', () => {
  it.each([
    ['headers', 'UND_ERR_HEADERS_TIMEOUT', false],
    ['body', 'UND_ERR_BODY_TIMEOUT', true],
  ])('outlasts the %s timeout undici applies to every other request, as a plain request to the same server shows', async (_name, timeoutCode, startsBody) => {
    vi.useRealTimers();
    useShortFetchTimeouts(100);
    const requestArrived = createDeferred();
    const firstDelta = createDeferred();
    const plainRequestTimedOut = createDeferred();
    const origin = await startLoopbackServer(async (request, response) => {
      if (startsBody) {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.write(deltaFrame('Начало'));
      }

      if (request.method !== 'POST') {
        return;
      }

      requestArrived.resolve();
      await plainRequestTimedOut.promise;

      if (!startsBody) {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
      }

      response.end(`${deltaFrame(' и конец.')}${STREAM_END}`);
    });

    const completion = completeChat(globalHttpFetch, { onDelta: () => firstDelta.resolve() }, { origin });
    await (startsBody ? firstDelta.promise : requestArrived.promise);
    const plainFailure = await globalHttpFetch(`${origin}/plain`, {})
      .then((response) => response.text())
      .catch((error: unknown) => error);
    plainRequestTimedOut.resolve();

    expect(fetchFailureCodeOf(plainFailure)).toBe(timeoutCode);
    expect((await completion).content).toBe(startsBody ? 'Начало и конец.' : 'и конец.');
  });

  it('closes the connection of a stalled stream, so the server stops generating', async () => {
    const firstDelta = createDeferred();
    const connectionClosed = createDeferred();
    const origin = await startLoopbackServer((_request, response) => {
      response.once('close', () => connectionClosed.resolve());
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(deltaFrame('Начало'));
    });
    const completion = completeChat(globalHttpFetch, { onDelta: () => firstDelta.resolve() }, { origin });
    await firstDelta.promise;

    vi.advanceTimersByTime(5 * MINUTE_MS);

    await expect(completion).rejects.toEqual(STALLED);
    await connectionClosed.promise;
  });
});
