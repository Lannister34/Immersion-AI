import { describe, expect, it } from 'vitest';

import { RedirectRefusedError } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import { startLoopbackServer } from '../../../../test-support/loopback-server.js';
import { providerRequestFailure } from './provider-request-failure.js';

const TIMEOUT_MESSAGE = 'Провайдер не ответил за отведённое время, запрос прерван.';

function failureWithCauseCode(code: string): TypeError {
  return new TypeError('fetch failed', { cause: Object.assign(new Error('cause'), { code }) });
}

const PROVIDER_URL = 'http://127.0.0.1:5001/v1';

function explanationFor(error: unknown, providerUrl = PROVIDER_URL): string {
  return providerRequestFailure(error, providerUrl).explanation;
}

describe('providerRequestFailure', () => {
  it('names a request that ran out of time', () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');

    expect(explanationFor(timeout)).toBe(TIMEOUT_MESSAGE);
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

    expect(failure.explanation).toBe('Провайдер недоступен: http://127.0.0.1:5001.');
    expect(failure.cause).toBeUndefined();
  });

  it('names only the class of a failure without a code in its message, which gets logged', () => {
    const failure = providerRequestFailure(
      new TypeError('Headers.append: "Bearer sk-canary" is an invalid header value.'),
      PROVIDER_URL,
    );

    expect(failure.message).toBe('Провайдер недоступен (TypeError): http://127.0.0.1:5001.');
    expect(failure.stack).not.toContain('sk-canary');
  });

  it('leaves the path and the query of the stored address out of the message', () => {
    const message = explanationFor(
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

  it('explains a refused redirect with its address, and keeps that address out of the message, which gets logged', () => {
    const redirect = new RedirectRefusedError(307, 'https://elsewhere.test/v1?token=hunter2');
    const failure = providerRequestFailure(redirect, PROVIDER_URL);

    expect(failure.explanation).toBe(redirect.message);
    expect(failure.message).toBe('Провайдер ответил перенаправлением (HTTP 307).');
    expect(failure.cause).toBeUndefined();
  });

  it('fits the ComfyUI nodes, which show the first 300 bytes of the /v1 error body', () => {
    const envelopePrefix = '{"error":{"code":"provider_failed","message":"';
    const refused = explanationFor(
      failureWithCauseCode('ECONNREFUSED'),
      'https://api.long-provider-name.example.com/v1',
    );

    expect(Buffer.byteLength(envelopePrefix + refused)).toBeLessThanOrEqual(300);
  });
});

describe('a dropped connection of the fetch Node gives the API, over a real socket', () => {
  it('carries the reason as a code on the cause, not in the message of the error', async () => {
    const origin = await startLoopbackServer((request) => {
      request.socket.destroy();
    });

    const failure = await fetch(`${origin}/v1/messages`).catch((error: unknown) => error);

    expect(failure).toMatchObject({ message: 'fetch failed' });
    expect(explanationFor(failure, `${origin}/v1`)).toMatch(
      /^Провайдер недоступен \([A-Z_]+\): http:\/\/127\.0\.0\.1:\d+\.$/u,
    );
  });
});
