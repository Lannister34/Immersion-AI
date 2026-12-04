import { QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished } from 'vitest';

import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatListQueryOptions } from './chat-list-query';

describe('chatListQueryOptions', () => {
  it('a superseded chat search aborts its request', () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    const search = new QueryObserver(createTestQueryClient(), chatListQueryOptions('мая'));
    onTestFinished(search.subscribe(() => undefined));

    search.setOptions(chatListQueryOptions('маяк'));

    const [first, second] = fetch.mock.calls;
    expect(first?.[0]).toBe(`/api/chats?q=${encodeURIComponent('мая')}`);
    expect(first?.[1]?.signal?.aborted).toBe(true);
    expect(second?.[0]).toBe(`/api/chats?q=${encodeURIComponent('маяк')}`);
    expect(second?.[1]?.signal?.aborted).toBe(false);
  });
});
