import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createHttpStub } from '../../test-support/http-stub.js';
import { startRedirectingServers } from '../../test-support/redirecting-servers.js';
import { fetchJson } from './fetch-json.js';
import { RedirectRefusedError } from './fetch-refusing-redirects.js';
import { globalHttpFetch } from './global-http-fetch.js';

const URL_UNDER_TEST = 'http://127.0.0.1:5001/props';
const INIT = { timeoutMs: 10_000 };
const NamedSchema = z.object({ name: z.string() });

describe('fetchJson', () => {
  it('sends the request as given and answers the parsed body', async () => {
    const http = createHttpStub();
    http.on('POST', URL_UNDER_TEST, () => Response.json({ extra: 1, name: 'Модель' }));

    const answer = await fetchJson(
      http.fetch,
      URL_UNDER_TEST,
      { ...INIT, body: '{"q":"Привет"}', headers: { Accept: 'application/json' }, method: 'POST' },
      NamedSchema,
    );

    expect(answer).toEqual({ name: 'Модель' });
    expect(http.requests[0]?.bodyText).toBe('{"q":"Привет"}');
    expect(http.requests[0]?.headers.get('accept')).toBe('application/json');
  });

  it('a non-ok response cancels its body and returns null', async () => {
    const http = createHttpStub();
    const cancel = vi.fn();
    http.on('GET', URL_UNDER_TEST, () => new Response(new ReadableStream({ cancel }), { status: 401 }));

    await expect(fetchJson(http.fetch, URL_UNDER_TEST, INIT, NamedSchema)).resolves.toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('a body that refuses to be cancelled still reads as null', async () => {
    const http = createHttpStub();
    const cancel = () => Promise.reject(new Error('socket is gone'));
    http.on('GET', URL_UNDER_TEST, () => new Response(new ReadableStream({ cancel }), { status: 500 }));

    await expect(fetchJson(http.fetch, URL_UNDER_TEST, INIT, NamedSchema)).resolves.toBeNull();
  });

  it.each([null, [], 'text', { name: 7 }])('a wrong shape returns null: %j', async (payload) => {
    const http = createHttpStub();
    http.on('GET', URL_UNDER_TEST, () => Response.json(payload));

    await expect(fetchJson(http.fetch, URL_UNDER_TEST, INIT, NamedSchema)).resolves.toBeNull();
  });

  it('a body that is not JSON rejects, since the server did not answer the question at all', async () => {
    const http = createHttpStub();
    http.on('GET', URL_UNDER_TEST, () => new Response('<html>Вход</html>'));

    await expect(fetchJson(http.fetch, URL_UNDER_TEST, INIT, NamedSchema)).rejects.toBeInstanceOf(SyntaxError);
  });

  it('an abort propagates when the server stays silent past the timeout', async () => {
    const http = createHttpStub();
    http.hold('GET', URL_UNDER_TEST);

    await expect(fetchJson(http.fetch, URL_UNDER_TEST, { timeoutMs: 1 }, NamedSchema)).rejects.toMatchObject({
      name: 'TimeoutError',
    });
  });

  it("an abort of the caller's signal rejects with its reason and aborts the request", async () => {
    const http = createHttpStub();
    const request = http.hold('GET', URL_UNDER_TEST);
    const caller = new AbortController();
    const reason = new Error('Клиент ушёл.');

    const answer = fetchJson(http.fetch, URL_UNDER_TEST, { ...INIT, signal: caller.signal }, NamedSchema);
    await request.started;
    caller.abort(reason);

    await expect(answer).rejects.toBe(reason);
    await request.aborted;
  });

  it('refuses a redirect, so no header of the request reaches the redirect target', async () => {
    const servers = await startRedirectingServers();
    const init = { ...INIT, headers: { 'x-api-key': 'sk-canary' } };

    await expect(
      fetchJson(globalHttpFetch, `${servers.redirectingOrigin}/props`, init, NamedSchema),
    ).rejects.toBeInstanceOf(RedirectRefusedError);
    expect(servers.collected).toEqual([]);
  });
});
