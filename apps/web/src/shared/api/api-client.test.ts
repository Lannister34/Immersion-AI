import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { type ApiClient, type ApiClientOptions, createApiClient } from './api-client';
import { ApiError } from './api-error';
import { GENERATION_REQUEST_TIMEOUT_MS } from './request-timeouts';

const DEFAULT_TIMEOUT_MS = 30_000;
const ItemSchema = z.object({ name: z.string() });
const RenameSchema = z.object({ name: z.string().trim().min(1) });

type StubFetch = ApiClientOptions['fetch'];

interface Arranged {
  client: ApiClient;
  fetch: ReturnType<typeof vi.fn<StubFetch>>;
  onSessionEnded: ReturnType<typeof vi.fn<() => void>>;
}

function arrange(respond: StubFetch, apiOrigin: string | null = null): Arranged {
  const fetch = vi.fn<StubFetch>(respond);
  const onSessionEnded = vi.fn<() => void>();
  const client = createApiClient({ apiOrigin, defaultTimeoutMs: DEFAULT_TIMEOUT_MS, fetch, onSessionEnded });

  return { client, fetch, onSessionEnded };
}

function answer(body: string, status: number, contentType = 'application/json'): StubFetch {
  return async () => new Response(body, { headers: { 'Content-Type': contentType }, status });
}

function answerWhenAborted(): StubFetch {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    });
}

async function failureOf(request: Promise<unknown>): Promise<ApiError> {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  );

  if (!(error instanceof ApiError)) {
    throw new Error(`expected an ApiError, got ${String(error)}`);
  }
  return error;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createApiClient', () => {
  it('returns the parsed body of a 200', async () => {
    const { client } = arrange(answer('{"name":"Маяк","extra":1}', 200));

    await expect(client.get('/api/items/1', ItemSchema)).resolves.toEqual({ name: 'Маяк' });
  });

  it('sends a parsed JSON body with JSON headers', async () => {
    const { client, fetch } = arrange(answer('{"name":"Маяк"}', 200));

    await client.put('/api/items/1', { name: '  Маяк  ' }, RenameSchema, ItemSchema);

    const [, init] = fetch.mock.calls[0] ?? [];
    expect(init).toMatchObject({
      body: '{"name":"Маяк"}',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      method: 'PUT',
    });
  });

  it('a problem body becomes a problem error with the server message', async () => {
    const { client } = arrange(answer('{"code":"chat_title_conflict","message":"Чат уже переименовали."}', 409));

    const error = await failureOf(client.get('/api/items/1', ItemSchema));

    expect(error).toMatchObject({
      kind: 'problem',
      problem: { code: 'chat_title_conflict', message: 'Чат уже переименовали.' },
      statusCode: 409,
    });
  });

  it('an empty 500 becomes an http error without a fabricated message', async () => {
    const { client } = arrange(answer('', 500));

    const error = await failureOf(client.get('/api/items/1', ItemSchema));

    expect(error).toMatchObject({ kind: 'http', problem: null, statusCode: 500 });
  });

  it('an HTML 502 becomes an http error', async () => {
    const { client } = arrange(answer('<html><body>Bad Gateway</body></html>', 502, 'text/html'));

    const error = await failureOf(client.post('/api/items', { name: 'Маяк' }, RenameSchema, ItemSchema));

    expect(error).toMatchObject({ kind: 'http', problem: null, statusCode: 502 });
  });

  it('a non-JSON 200 is malformed', async () => {
    const { client } = arrange(answer('<!doctype html><p>index</p>', 200, 'text/html'));

    const error = await failureOf(client.get('/api/items/1', ItemSchema));

    expect(error).toMatchObject({ kind: 'malformed', statusCode: 200 });
  });

  it('a 200 that fails the response schema is a contract error', async () => {
    const { client } = arrange(answer('{"name":42}', 200));

    const error = await failureOf(client.get('/api/items/1', ItemSchema));

    expect(error.kind).toBe('contract');
    expect(error.issues).toEqual([{ message: expect.any(String), path: 'name' }]);
  });

  it('a refused connection is a network error', async () => {
    const refused = new TypeError('fetch failed');
    const { client } = arrange(() => Promise.reject(refused));

    const error = await failureOf(client.get('/api/items/1', ItemSchema));

    expect(error).toMatchObject({ cause: refused, kind: 'network', statusCode: null });
  });

  it('an invalid request body is rejected before any request is sent', async () => {
    const { client, fetch } = arrange(answer('{"name":"Маяк"}', 200));

    const error = await failureOf(client.patch('/api/items/1', { name: '   ' }, RenameSchema, ItemSchema));

    expect(error.kind).toBe('invalid-request');
    expect(error.issues.map((issue) => issue.path)).toEqual(['name']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('the base url prefixes every path', async () => {
    const { client, fetch } = arrange(answer('{"name":"Маяк"}', 200), 'http://127.0.0.1:4799');

    await client.get('/api/chats/%D1%87%D0%B0%D1%82', ItemSchema);

    expect(fetch.mock.calls[0]?.[0]).toBe('http://127.0.0.1:4799/api/chats/%D1%87%D0%B0%D1%82');
    expect(client.url('/api/chats/x/export')).toBe('http://127.0.0.1:4799/api/chats/x/export');
  });

  it('leaves a path relative to the page when no API origin is configured', () => {
    const { client } = arrange(answer('{}', 200));

    expect(client.url('/api/chats')).toBe('/api/chats');
  });

  it('a delete without content resolves on 204 and classifies a failure like any other call', async () => {
    const { client } = arrange(async () => new Response(null, { status: 204 }));
    await expect(client.deleteWithoutContent('/api/items/1')).resolves.toBeUndefined();

    const failing = arrange(answer('{"code":"character_not_found","message":"Персонаж не найден."}', 404));
    const error = await failureOf(failing.client.deleteWithoutContent('/api/items/1'));
    expect(error).toMatchObject({ kind: 'problem', statusCode: 404 });
  });
});

describe('a request that outlives its time limit', () => {
  it('an expired default timeout yields a timeout error', async () => {
    vi.useFakeTimers();
    const { client } = arrange(answerWhenAborted());

    const pending = failureOf(client.get('/api/items/1', ItemSchema));
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);

    await expect(pending).resolves.toMatchObject({ kind: 'timeout', statusCode: null });
  });

  it('is still waiting one tick before the limit', async () => {
    vi.useFakeTimers();
    const { client, fetch } = arrange(answerWhenAborted());

    const pending = failureOf(client.get('/api/items/1', ItemSchema));
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);

    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ kind: 'timeout' });
  });

  it('a longer per-call limit replaces the default', async () => {
    vi.useFakeTimers();
    const { client, fetch } = arrange(answerWhenAborted());

    const pending = failureOf(
      client.post('/api/generation/lorebook', { name: 'Маяк' }, RenameSchema, ItemSchema, {
        timeoutMs: GENERATION_REQUEST_TIMEOUT_MS,
      }),
    );
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);
    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(GENERATION_REQUEST_TIMEOUT_MS - DEFAULT_TIMEOUT_MS);
    await expect(pending).resolves.toMatchObject({ kind: 'timeout' });
  });

  it('the generation limit outlasts the API provider deadline of 10 minutes', async () => {
    vi.useFakeTimers();
    const { client, fetch } = arrange(answerWhenAborted());

    void failureOf(
      client.post('/api/generation/lorebook', { name: 'Маяк' }, RenameSchema, ItemSchema, {
        timeoutMs: GENERATION_REQUEST_TIMEOUT_MS,
      }),
    );
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(false);
  });

  it('leaves no timer behind once the request has answered', async () => {
    vi.useFakeTimers();
    const { client } = arrange(answer('{"name":"Маяк"}', 200));

    await client.get('/api/items/1', ItemSchema);

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a request its caller gives up on', () => {
  it('a caller abort yields an aborted error and reaches fetch', async () => {
    const { client, fetch } = arrange(answerWhenAborted());
    const caller = new AbortController();

    const pending = failureOf(client.get('/api/items/1', ItemSchema, { signal: caller.signal }));
    caller.abort();

    await expect(pending).resolves.toMatchObject({ kind: 'aborted' });
    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  });

  it('a signal aborted before the call sends nothing', async () => {
    const { client, fetch } = arrange(answer('{"name":"Маяк"}', 200));
    const caller = new AbortController();
    caller.abort();

    const error = await failureOf(client.get('/api/items/1', ItemSchema, { signal: caller.signal }));

    expect(error.kind).toBe('aborted');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('a request whose web session has ended', () => {
  const SESSION_ENDED = '{"code":"web_login_required","message":"Сеанс закончился: обновите страницу."}';

  it('reports the ended session, as a page load always asks for the password', async () => {
    const { client, onSessionEnded } = arrange(answer(SESSION_ENDED, 401));

    const error = await failureOf(client.get('/api/chats', ItemSchema));

    expect(error).toMatchObject({ kind: 'problem', statusCode: 401 });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('reports it on a delete that answers without a body too', async () => {
    const { client, onSessionEnded } = arrange(answer(SESSION_ENDED, 401));

    await failureOf(client.deleteWithoutContent('/api/chats/x'));

    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('leaves other errors, a plain 401 among them, to the caller', async () => {
    const { client, onSessionEnded } = arrange(answer('{"code":"unauthorized","message":"Нет доступа."}', 401));

    await failureOf(client.get('/api/chats', ItemSchema));

    expect(onSessionEnded).not.toHaveBeenCalled();
  });
});
