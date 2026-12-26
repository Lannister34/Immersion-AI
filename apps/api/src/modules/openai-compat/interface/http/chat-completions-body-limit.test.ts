import { once } from 'node:events';
import net from 'node:net';
import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { OpenAiErrorFixtureSchema } from '../../../../test-support/openai-response-fixture-schemas.js';
import { readProviderChatRequest } from '../../../../test-support/provider-chat-request.js';
import { openAiChatCompletion } from '../../../../test-support/provider-responses.js';
import { createTestApi, type TestApi } from '../../../../test-support/test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6017';
const CHAT_ROUTE = '/v1/chat/completions';
const BODY_LIMIT_KEY = 'IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB';
const MEBIBYTE = 1024 * 1024;
const JSON_HEADERS = { 'content-type': 'application/json' };

function chatBodyOf(bytes: number): { readonly body: string; readonly content: string } {
  const frame = JSON.stringify({ messages: [{ content: '', role: 'user' }] });
  const room = bytes - Buffer.byteLength(frame);
  const content = 'ж'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2);

  return { body: JSON.stringify({ messages: [{ content, role: 'user' }] }), content };
}

function declareBodyOf(api: TestApi, url: string, bytes: number) {
  return api.app.inject({
    headers: { ...JSON_HEADERS, 'content-length': String(bytes) },
    method: 'POST',
    payload: '{}',
    url,
  });
}

async function uploadWholeBodyBeforeReading(origin: string, bytes: number): Promise<string> {
  const socket = net.connect(Number(new URL(origin).port), '127.0.0.1');
  await once(socket, 'connect');
  socket.write(
    `POST ${CHAT_ROUTE} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: ${bytes}\r\n\r\n`,
  );
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.write(Buffer.alloc(bytes, 'x'), () => resolve());
  });
  const answer: Buffer[] = [];

  for await (const chunk of socket) {
    answer.push(chunk);
  }

  return Buffer.concat(answer).toString('utf8');
}

function tooLargeAt(mebibytes: number) {
  return {
    error: {
      code: 'request_too_large',
      message: `The request body is too large: POST ${CHAT_ROUTE} accepts up to ${mebibytes} MiB, set by ${BODY_LIMIT_KEY}.`,
      type: 'invalid_request_error',
    },
  };
}

describe('body limit of POST /v1/chat/completions', () => {
  it('passes a body of exactly the configured limit to the provider, counting bytes and not characters', async () => {
    const api = await createTestApi({ environment: { [BODY_LIMIT_KEY]: '1' } });
    await api.settings.useExternalProvider({ model: 'fixture-model', url: PROVIDER_URL });
    api.http.on('POST', `${PROVIDER_URL}${CHAT_ROUTE}`, () => openAiChatCompletion('Готово.'));
    const { body, content } = chatBodyOf(MEBIBYTE);

    const response = await api.app.inject({ headers: JSON_HEADERS, method: 'POST', payload: body, url: CHAT_ROUTE });

    expect(Buffer.byteLength(body)).toBe(MEBIBYTE);
    expect(response.statusCode).toBe(200);
    expect(readProviderChatRequest(api.http).messages[0]?.content === content).toBe(true);
  });

  it('answers a body one byte over the configured limit with 413 in the OpenAI envelope, naming the limit and its key', async () => {
    const api = await createTestApi({ environment: { [BODY_LIMIT_KEY]: '1' } });

    const response = await api.app.inject({
      headers: JSON_HEADERS,
      method: 'POST',
      payload: chatBodyOf(MEBIBYTE + 1).body,
      url: CHAT_ROUTE,
    });

    expect(response.statusCode).toBe(413);
    expect(OpenAiErrorFixtureSchema.parse(response.json())).toEqual(tooLargeAt(1));
    expect(api.http.requestLines()).toEqual([]);
  });

  it('answers a streamed body that never declares its length with the same 413', async () => {
    const api = await createTestApi({ environment: { [BODY_LIMIT_KEY]: '1' } });
    const { body } = chatBodyOf(MEBIBYTE + 1);

    const response = await api.app.inject({
      headers: JSON_HEADERS,
      method: 'POST',
      payload: Readable.from([Buffer.from(body.slice(0, 1000)), Buffer.from(body.slice(1000))]),
      url: CHAT_ROUTE,
    });

    expect(response.statusCode).toBe(413);
    expect(OpenAiErrorFixtureSchema.parse(response.json())).toEqual(tooLargeAt(1));
  });

  it('lets a client that reads nothing until its whole upload is sent, as Python urllib does, still receive the 413', async () => {
    const api = await createTestApi({ environment: { [BODY_LIMIT_KEY]: '1' } });

    const answer = await uploadWholeBodyBeforeReading(await api.listen(), 12 * MEBIBYTE);

    expect(answer).toMatch(/^HTTP\/1\.1 413 /u);
    expect(answer).toContain(JSON.stringify(tooLargeAt(1)));
  });

  it('refuses by default a body declared over 256 MiB, and only that one', async () => {
    const api = await createTestApi();

    const atTheLimit = await declareBodyOf(api, CHAT_ROUTE, 256 * MEBIBYTE);
    const overTheLimit = await declareBodyOf(api, CHAT_ROUTE, 256 * MEBIBYTE + 1);

    expect(atTheLimit.statusCode).toBe(400);
    expect(overTheLimit.statusCode).toBe(413);
    expect(OpenAiErrorFixtureSchema.parse(overTheLimit.json())).toEqual(tooLargeAt(256));
  });

  it.each(['1', '500'])('leaves /api at 16 MiB and its own problem format when /v1 is set to %s MiB', async (limit) => {
    const api = await createTestApi({ environment: { [BODY_LIMIT_KEY]: limit } });

    const atTheLimit = await declareBodyOf(api, '/api/characters/import', 16 * MEBIBYTE);
    const overTheLimit = await declareBodyOf(api, '/api/characters/import', 16 * MEBIBYTE + 1);

    expect(atTheLimit.statusCode).toBe(400);
    expect(overTheLimit.statusCode).toBe(413);
    expect(overTheLimit.json()).toEqual({ code: 'payload_too_large', message: 'Тело запроса слишком большое.' });
  });
});
