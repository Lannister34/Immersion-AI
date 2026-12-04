import { QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatSessionQueryKey, chatSessionQueryOptions } from './chat-session-query';

function signalOfCall(fetch: ReturnType<typeof stubFetch>, index: number): AbortSignal | undefined {
  return fetch.mock.calls[index]?.[1]?.signal ?? undefined;
}

describe('chatSessionQueryOptions', () => {
  it('the session query forwards the abort signal to its request', async () => {
    const fetch = stubFetch().mockResolvedValue(Response.json(buildChatSession('chat-1', ['Привет'])));

    await createTestQueryClient().fetchQuery(chatSessionQueryOptions('chat-1'));

    expect(signalOfCall(fetch, 0)).toBeInstanceOf(AbortSignal);
    expect(signalOfCall(fetch, 0)?.aborted).toBe(false);
  });

  it('cancelling the query aborts the request in flight', async () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    const client = createTestQueryClient();
    const pending = client.fetchQuery(chatSessionQueryOptions('chat-1')).catch(() => null);

    await client.cancelQueries({ queryKey: chatSessionQueryKey('chat-1') });
    await pending;

    expect(signalOfCall(fetch, 0)?.aborted).toBe(true);
  });

  it('leaving the chat before its session loads aborts the request', () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    const observer = new QueryObserver(createTestQueryClient(), chatSessionQueryOptions('chat-1'));
    const leave = observer.subscribe(() => undefined);

    expect(signalOfCall(fetch, 0)?.aborted).toBe(false);
    leave();

    expect(signalOfCall(fetch, 0)?.aborted).toBe(true);
  });
});
