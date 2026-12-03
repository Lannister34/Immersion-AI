import { describe, expect, it } from 'vitest';

import { startLoopbackServer } from '../../../../test-support/loopback-server.js';
import { useShortFetchTimeouts } from '../../../../test-support/short-fetch-timeouts.js';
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

describe('providerRequestFailure', () => {
  it('names a provider that sent no response headers in time instead of a bare "fetch failed"', () => {
    const failure = providerRequestFailure(failureWithCauseCode('UND_ERR_HEADERS_TIMEOUT'));

    expect(failure).toBeInstanceOf(ProviderGenerationError);
    expect(failure.message).toBe(HEADERS_TIMEOUT_MESSAGE);
  });

  it('names the overall generation time limit', () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');

    expect(providerRequestFailure(timeout).message).toBe(OVERALL_TIMEOUT_MESSAGE);
  });

  it('keeps the message of any other failure, such as a refused connection', () => {
    expect(providerRequestFailure(failureWithCauseCode('ECONNREFUSED')).message).toBe('fetch failed');
    expect(providerRequestFailure(new Error('сокет закрыт')).message).toBe('сокет закрыт');
  });

  it('ignores a cause code that names an object prototype key', () => {
    expect(transportTimeoutMessage(failureWithCauseCode('constructor'))).toBeUndefined();
    expect(transportTimeoutMessage(failureWithCauseCode('toString'))).toBeUndefined();
  });

  it('falls back to a generic message for a thrown value that is not an error', () => {
    expect(providerRequestFailure('нечто').message).toBe('Provider request failed.');
  });

  it('fits the ComfyUI nodes, which show the first 300 bytes of the /v1 error body', () => {
    const envelopePrefix = '{"error":{"code":"provider_failed","message":"';

    for (const message of [HEADERS_TIMEOUT_MESSAGE, BODY_TIMEOUT_MESSAGE, OVERALL_TIMEOUT_MESSAGE]) {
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
