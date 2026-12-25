import type { ChatSessionDto } from '@immersion/contracts/chats';
import { type QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { stubFetch } from '../../../test-support/stub-fetch';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
import { chatListQueryKey } from './chat-list-query';
import {
  applyChatSessionSnapshot,
  applyChatSummary,
  invalidateChatSessionDerivedQueries,
  invalidateChatTranscript,
  readCachedChatSession,
  rereadChatSession,
} from './chat-session-cache';
import { chatSessionDerivedQueryKey, chatSessionQueryKey, chatSessionQueryOptions } from './chat-session-query';

const CHAT_ID = 'mayak_v-tumane-01';
const OTHER_CHAT_ID = 'gavan';
const PREVIEW_KEY = [...chatSessionDerivedQueryKey(CHAT_ID), 'reply-preview', ''];
const OTHER_PREVIEW_KEY = [...chatSessionDerivedQueryKey(OTHER_CHAT_ID), 'reply-preview', ''];

const BEFORE = buildChatSession(CHAT_ID, ['Привет']);
const AFTER = buildChatSession(CHAT_ID, ['Привет', 'Здравствуй']);
const WITH_REPLY = buildChatSession(CHAT_ID, ['Привет', 'Здравствуй', 'Ответ модели']);

function arrangeCache(session: ChatSessionDto = BEFORE): QueryClient {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), session);
  queryClient.setQueryData([...chatListQueryKey, ''], { items: [session.chat] });
  queryClient.setQueryData(PREVIEW_KEY, 'предпросмотр');
  queryClient.setQueryData(OTHER_PREVIEW_KEY, 'чужой предпросмотр');
  return queryClient;
}

function openSession(queryClient: QueryClient): void {
  const observer = new QueryObserver(queryClient, { ...chatSessionQueryOptions(CHAT_ID), staleTime: 60_000 });
  onTestFinished(observer.subscribe(() => undefined));
}

function isStale(queryClient: QueryClient, queryKey: readonly unknown[]): boolean | undefined {
  return queryClient.getQueryState(queryKey)?.isInvalidated;
}

function contentsOf(queryClient: QueryClient): string[] | undefined {
  return readCachedChatSession(queryClient, CHAT_ID)?.messages.map((message) => message.content);
}

describe('applyChatSessionSnapshot', () => {
  it('applying a snapshot updates the session without marking it stale or reading it again', () => {
    const fetch = stubFetch();
    const queryClient = arrangeCache();
    openSession(queryClient);

    applyChatSessionSnapshot(queryClient, AFTER, readCachedChatSession(queryClient, CHAT_ID));

    expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual(AFTER);
    expect(isStale(queryClient, chatSessionQueryKey(CHAT_ID))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("applying a snapshot marks the list and this chat's previews stale and leaves other chats' previews alone", () => {
    const queryClient = arrangeCache();

    applyChatSessionSnapshot(queryClient, AFTER, readCachedChatSession(queryClient, CHAT_ID));

    expect(isStale(queryClient, PREVIEW_KEY)).toBe(true);
    expect(isStale(queryClient, [...chatListQueryKey, ''])).toBe(true);
    expect(isStale(queryClient, OTHER_PREVIEW_KEY)).toBe(false);
  });

  it('a snapshot the cache has moved past is not written, and the server is asked instead', async () => {
    const fetch = stubFetch().mockResolvedValue(Response.json(WITH_REPLY));
    const queryClient = arrangeCache();
    openSession(queryClient);
    const sentFrom = readCachedChatSession(queryClient, CHAT_ID);
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), WITH_REPLY);

    applyChatSessionSnapshot(queryClient, AFTER, sentFrom);

    expect(contentsOf(queryClient)).toEqual(['Привет', 'Здравствуй', 'Ответ модели']);
    await waitUntilPasses(() => expect(queryClient.isFetching()).toBe(0));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(contentsOf(queryClient)).toEqual(['Привет', 'Здравствуй', 'Ответ модели']);
  });

  it('a read that was already in flight is restarted, so its older answer never replaces the snapshot', async () => {
    const fetch = stubFetch().mockImplementationOnce(hangUntilAborted).mockResolvedValue(Response.json(AFTER));
    const queryClient = arrangeCache();
    openSession(queryClient);
    void queryClient.invalidateQueries({ exact: true, queryKey: chatSessionQueryKey(CHAT_ID) });

    applyChatSessionSnapshot(queryClient, AFTER, readCachedChatSession(queryClient, CHAT_ID));

    expect(contentsOf(queryClient)).toEqual(['Привет', 'Здравствуй']);
    await waitUntilPasses(() => expect(queryClient.isFetching()).toBe(0));
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('applyChatSummary', () => {
  const RENAMED = { ...BEFORE.chat, title: 'Буря' };

  it('a summary merges into the cached session', () => {
    const queryClient = arrangeCache();

    applyChatSummary(queryClient, RENAMED, readCachedChatSession(queryClient, CHAT_ID));

    expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual({ ...BEFORE, chat: RENAMED });
    expect(isStale(queryClient, [...chatListQueryKey, ''])).toBe(true);
    expect(isStale(queryClient, PREVIEW_KEY)).toBe(false);
  });

  it('a summary of a chat that is not cached creates no session', () => {
    const queryClient = createTestQueryClient();

    applyChatSummary(queryClient, RENAMED, undefined);

    expect(readCachedChatSession(queryClient, CHAT_ID)).toBeUndefined();
  });

  it('a summary the cache has moved past marks the session stale and keeps the newer transcript', () => {
    const queryClient = arrangeCache();
    const sentFrom = readCachedChatSession(queryClient, CHAT_ID);
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), WITH_REPLY);

    applyChatSummary(queryClient, RENAMED, sentFrom);

    expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual(WITH_REPLY);
    expect(isStale(queryClient, chatSessionQueryKey(CHAT_ID))).toBe(true);
  });
});

describe('invalidation', () => {
  it('invalidating the transcript covers the session, its previews and the list, and no other chat', async () => {
    const queryClient = arrangeCache();

    await invalidateChatTranscript(queryClient, CHAT_ID);

    expect(isStale(queryClient, chatSessionQueryKey(CHAT_ID))).toBe(true);
    expect(isStale(queryClient, PREVIEW_KEY)).toBe(true);
    expect(isStale(queryClient, [...chatListQueryKey, ''])).toBe(true);
    expect(isStale(queryClient, OTHER_PREVIEW_KEY)).toBe(false);
  });

  it('invalidating the derived queries of every chat leaves the sessions themselves alone', async () => {
    const queryClient = arrangeCache();

    await invalidateChatSessionDerivedQueries(queryClient);

    expect(isStale(queryClient, PREVIEW_KEY)).toBe(true);
    expect(isStale(queryClient, OTHER_PREVIEW_KEY)).toBe(true);
    expect(isStale(queryClient, chatSessionQueryKey(CHAT_ID))).toBe(false);
    expect(isStale(queryClient, [...chatListQueryKey, ''])).toBe(false);
  });
});

describe('rereadChatSession', () => {
  it('takes the transcript the server holds', async () => {
    stubFetch().mockResolvedValue(Response.json(AFTER));
    const queryClient = arrangeCache();

    expect(await rereadChatSession(queryClient, CHAT_ID)).toBe(true);

    expect(contentsOf(queryClient)).toEqual(['Привет', 'Здравствуй']);
    expect(isStale(queryClient, chatSessionQueryKey(CHAT_ID))).toBe(false);
    expect(isStale(queryClient, PREVIEW_KEY)).toBe(true);
  });

  it('keeps the cached session readable but stale when the server cannot be reached', async () => {
    stubFetch().mockRejectedValue(new TypeError('Failed to fetch'));
    const queryClient = arrangeCache();

    expect(await rereadChatSession(queryClient, CHAT_ID)).toBe(false);

    expect(queryClient.getQueryState(chatSessionQueryKey(CHAT_ID))).toMatchObject({
      data: BEFORE,
      error: null,
      isInvalidated: true,
      status: 'success',
    });
  });

  it('never replaces a session that was written while it was being read', async () => {
    const answer = createDeferred<Response>();
    const fetch = stubFetch().mockReturnValue(answer.promise);
    const queryClient = arrangeCache();
    const reread = rereadChatSession(queryClient, CHAT_ID);
    await waitUntilPasses(() => expect(fetch).toHaveBeenCalledTimes(1));

    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), WITH_REPLY);
    answer.resolve(Response.json(BEFORE));
    expect(await reread).toBe(false);

    expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual(WITH_REPLY);
  });
});
