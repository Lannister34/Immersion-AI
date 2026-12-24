import { describe, expect, it } from 'vitest';

import { startLoopbackServer } from '../../test-support/loopback-server.js';
import { fetchFailureCodeOf } from './fetch-failure-code.js';
import { globalHttpFetch } from './global-http-fetch.js';

function failureCausedBy(cause: unknown): TypeError {
  return new TypeError('fetch failed', { cause });
}

describe('fetchFailureCodeOf', () => {
  it('reads the code built-in fetch puts on the cause when the connection is dropped', async () => {
    const origin = await startLoopbackServer((request) => {
      request.socket.destroy();
    });

    const failure = await globalHttpFetch(origin, {}).catch((error: unknown) => error);

    expect(failure).toMatchObject({ message: 'fetch failed' });
    expect(fetchFailureCodeOf(failure)).toMatch(/^(?:ECONNRESET|UND_ERR_SOCKET)$/u);
  });

  it.each([
    'ECONNREFUSED',
    'UND_ERR_HEADERS_TIMEOUT',
    'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  ])('reads the code %s', (code) => {
    expect(fetchFailureCodeOf(failureCausedBy({ code }))).toBe(code);
  });

  it.each([
    ['a cause without a code', failureCausedBy(new Error('bad port'))],
    ['a numeric code', failureCausedBy({ code: 111 })],
    ['a code that quotes an address', failureCausedBy({ code: 'http://user:hunter2@elsewhere.test' })],
    ['a code followed by other text', failureCausedBy({ code: 'ECONNREFUSED\nhunter2' })],
    ['an empty code', failureCausedBy({ code: '' })],
    ['an error without a cause', new Error('сокет закрыт')],
    ['a value that is not an error', { cause: { code: 'ECONNREFUSED' } }],
  ])('reads no code from %s', (_name, error) => {
    expect(fetchFailureCodeOf(error)).toBeNull();
  });
});
