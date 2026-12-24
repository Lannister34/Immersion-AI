import { describe, expect, it } from 'vitest';

import { RedirectRefusedError } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import { startLoopbackServer } from '../../../../test-support/loopback-server.js';
import { useShortFetchTimeouts } from '../../../../test-support/short-fetch-timeouts.js';
import { GenerationProviderUnavailableError } from '../../../providers/index.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';
import { providerRequestFailure, transportTimeoutMessage } from './provider-request-failure.js';

const HEADERS_TIMEOUT_MESSAGE =
  'Модель слишком долго не начинала отвечать, запрос прерван. Возможно, не хватает видеопамяти.';
const BODY_TIMEOUT_MESSAGE =
  'Модель надолго замолчала посреди ответа, запрос прерван. Возможно, не хватает видеопамяти.';
const OVERALL_TIMEOUT_MESSAGE = 'Ответ модели не уложился в отведённое время, запрос прерван.';

function failureWithCauseCode(code: string): TypeError {
  return new TypeError('fetch failed', { cause: Object.assign(new Error('cause'), { code }) });
}

const PROVIDER_URL = 'http://127.0.0.1:5001/v1';

function messageFor(error: unknown, providerUrl = PROVIDER_URL): string {
  return providerRequestFailure(error, providerUrl).message;
}

describe('providerRequestFailure', () => {
  it('names a provider that sent no response headers in time instead of a bare "fetch failed"', () => {
    const failure = providerRequestFailure(failureWithCauseCode('UND_ERR_HEADERS_TIMEOUT'), PROVIDER_URL);

    expect(failure).toBeInstanceOf(ProviderGenerationError);
    expect(failure.message).toBe(HEADERS_TIMEOUT_MESSAGE);
  });

  it('names the overall generation time limit', () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');

    expect(messageFor(timeout)).toBe(OVERALL_TIMEOUT_MESSAGE);
  });

  it.each([
    'ECONNREFUSED',
    'ENOTFOUND',
    'UND_ERR_SOCKET',
    'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  ])('names the cause code %s and the origin, and keeps the error as the cause', (code) => {
    const error = failureWithCauseCode(code);
    const failure = providerRequestFailure(error, PROVIDER_URL);

    expect(failure.message).toBe(`Провайдер недоступен (${code}): http://127.0.0.1:5001.`);
    expect(failure.cause).toBe(error);
  });

  it.each([
    [
      'whose cause has no code, such as a blocked port',
      new TypeError('fetch failed', { cause: new Error('bad port') }),
    ],
    ['whose cause code is not a code', failureWithCauseCode('http://user:hunter2@elsewhere.test')],
    ['without a cause', new Error('сокет закрыт')],
    ['that is not an error', 'нечто'],
  ])('names only the origin for a failure %s, never its text', (_name, error) => {
    const failure = providerRequestFailure(error, PROVIDER_URL);

    expect(failure.message).toBe('Провайдер недоступен: http://127.0.0.1:5001.');
    expect(failure.cause).toBe(error);
  });

  it('leaves the path and the query of the stored address out of the message', () => {
    const message = messageFor(
      failureWithCauseCode('ECONNREFUSED'),
      ' https://provider.test:8443/secret-path/v1?key=hunter2#token ',
    );

    expect(message).toBe('Провайдер недоступен (ECONNREFUSED): https://provider.test:8443.');
  });

  it('keeps a login and a password of the stored address out of the message and out of the cause, which gets logged', async () => {
    const providerUrl = 'http://writer:hunter2@127.0.0.1:5001/v1';
    const refusal = await fetch(providerUrl).catch((error: unknown) => error);
    expect(String(refusal)).toContain('hunter2');

    const failure = providerRequestFailure(refusal, providerUrl);

    expect(failure.message).toBe(
      'В адресе провайдера указаны логин или пароль, такой адрес не поддерживается: http://127.0.0.1:5001.',
    );
    expect(failure.cause).toBeUndefined();
  });

  it('keeps the explanations the app wrote itself', () => {
    const redirect = new RedirectRefusedError(307, 'https://elsewhere.test/v1');
    const unusableAddress = new GenerationProviderUnavailableError('Provider URL is empty.');

    expect(messageFor(redirect)).toBe(redirect.message);
    expect(messageFor(unusableAddress, '')).toBe('Provider URL is empty.');
  });

  it('ignores a cause code that names an object prototype key', () => {
    expect(transportTimeoutMessage(failureWithCauseCode('constructor'))).toBeUndefined();
    expect(transportTimeoutMessage(failureWithCauseCode('toString'))).toBeUndefined();
  });

  it('fits the ComfyUI nodes, which show the first 300 bytes of the /v1 error body', () => {
    const envelopePrefix = '{"error":{"code":"provider_failed","message":"';
    const refused = messageFor(failureWithCauseCode('ECONNREFUSED'), 'https://api.long-provider-name.example.com/v1');

    for (const message of [HEADERS_TIMEOUT_MESSAGE, BODY_TIMEOUT_MESSAGE, OVERALL_TIMEOUT_MESSAGE, refused]) {
      expect(Buffer.byteLength(envelopePrefix + message)).toBeLessThanOrEqual(300);
    }
  });
});

describe('timeouts of the fetch Node gives the API, with short undici timeouts over a real socket', () => {
  it('rejects fetch itself when the server sends no headers in time', async () => {
    useShortFetchTimeouts(100);
    const origin = await startLoopbackServer(() => undefined);

    const failure = await fetch(origin).catch((error: unknown) => error);

    expect(transportTimeoutMessage(failure)).toBe(HEADERS_TIMEOUT_MESSAGE);
  });

  it('resolves fetch and rejects the body read when the server goes silent after its headers', async () => {
    useShortFetchTimeouts(100);
    const origin = await startLoopbackServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: {}\n\n');
    });

    const response = await fetch(origin);
    const failure = await response.text().catch((error: unknown) => error);

    expect(transportTimeoutMessage(failure)).toBe(BODY_TIMEOUT_MESSAGE);
  });
});

describe('a dropped connection of the fetch Node gives the API, over a real socket', () => {
  it('carries the reason as a code on the cause, not in the message of the error', async () => {
    const origin = await startLoopbackServer((request) => {
      request.socket.destroy();
    });

    const failure = await fetch(`${origin}/v1/messages`).catch((error: unknown) => error);

    expect(failure).toMatchObject({ message: 'fetch failed' });
    expect(messageFor(failure, `${origin}/v1`)).toMatch(
      /^Провайдер недоступен \([A-Z_]+\): http:\/\/127\.0\.0\.1:\d+\.$/u,
    );
  });
});
