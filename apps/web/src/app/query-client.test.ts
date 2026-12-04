import { MutationObserver, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ApiError } from '../shared/api/api-error';
import { apiClient } from '../shared/api/app-api-client';
import { getApiErrorMessage } from '../shared/api/get-api-error-message';
import { DEFAULT_REQUEST_TIMEOUT_MS } from '../shared/api/request-timeouts';
import { hangUntilAborted } from '../test-support/hang-until-aborted';
import { stubFetch } from '../test-support/stub-fetch';
import { createAppQueryClient } from './query-client';

const ChatSchema = z.object({ id: z.string() });
const RenameCommandSchema = z.object({ title: z.string() });

function readChat(client: QueryClient): Promise<unknown> {
  return client.fetchQuery({
    queryFn: ({ signal }) => apiClient.get('/api/chats/chat-1', ChatSchema, { signal }),
    queryKey: ['chats', 'session', 'chat-1'],
  });
}

function settle(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('createAppQueryClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a query retries a network failure once, then fails', async () => {
    const fetch = stubFetch().mockRejectedValue(new TypeError('Failed to fetch'));
    const outcome = settle(readChat(createAppQueryClient()));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toMatchObject({ kind: 'network' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a query shows a deleted chat at once instead of retrying its 404', async () => {
    const fetch = stubFetch().mockResolvedValue(
      Response.json({ code: 'chat_not_found', message: 'Чат не найден.' }, { status: 404 }),
    );
    const outcome = settle(readChat(createAppQueryClient()));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(await outcome).toMatchObject({ kind: 'problem', statusCode: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a timed-out POST is not retried and asks the user to check whether it took effect', async () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    const rename = new MutationObserver(createAppQueryClient(), {
      mutationFn: (title: string) =>
        apiClient.post('/api/chats/chat-1/title', { title }, RenameCommandSchema, ChatSchema),
    });
    const outcome = settle(rename.mutate('Маяк'));

    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS * 4);

    const error = await outcome;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'timeout', method: 'POST' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getApiErrorMessage(error, 'Не удалось переименовать чат.')).toBe(
      'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
    );
  });
});
