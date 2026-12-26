import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { ListGenerationJobsResponse } from '@immersion/contracts/generation';
import { type QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { buildReplyJob } from '../../../test-support/generation-job-fixture';
import { stubFetch } from '../../../test-support/stub-fetch';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
import { chatSessionQueryKey, chatSessionQueryOptions, readCachedChatSession } from '../../chats/data';
import {
  applyChatReplyJobSettled,
  applyChatReplyJobStarted,
  applyChatReplySaved,
  settleUnreportedChatReplyJob,
  writeChatReplyJob,
} from './chat-reply-job-cache';
import { chatReplyPromptPreviewQueryOptions } from './chat-reply-prompt-preview-query';
import { chatGenerationJobsQueryKey } from './generation-jobs-query';

const CHAT_ID = 'mayak_v-tumane-01';
const OTHER_CHAT_ID = 'gavan';
const QUESTION = 'Что на маяке?';
const ANSWERED = [QUESTION, 'Прежний ответ'];
const JOB = buildReplyJob(CHAT_ID, 1);
const COMPLETED_JOB = { ...JOB, status: 'completed' as const };

function openChat(contents: readonly string[]): QueryClient {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), buildChatSession(CHAT_ID, contents));
  const observer = new QueryObserver(queryClient, { ...chatSessionQueryOptions(CHAT_ID), staleTime: 60_000 });
  onTestFinished(observer.subscribe(() => undefined));
  return queryClient;
}

function contentsOf(session: ChatSessionDto | undefined): string[] | undefined {
  return session?.messages.map((message) => message.content);
}

function cachedJobs(queryClient: QueryClient, chatId = CHAT_ID) {
  return queryClient.getQueryData<ListGenerationJobsResponse>(chatGenerationJobsQueryKey(chatId))?.items;
}

describe('a started reply job', () => {
  it.each([
    'reply',
    'answer',
    'continue',
  ] as const)('a started %s writes the job and the returned session without reading the session again', (kind) => {
    const fetch = stubFetch();
    const queryClient = openChat([]);
    const session = buildChatSession(CHAT_ID, [QUESTION]);
    const sentFrom = readCachedChatSession(queryClient, CHAT_ID);

    applyChatReplyJobStarted(queryClient, { kind, response: { job: JOB, session }, sentFrom });

    expect(cachedJobs(queryClient)).toEqual([JOB]);
    expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual(session);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a started regenerate keeps the reply its answer leaves out, because the chat file still holds it', () => {
    const queryClient = openChat(ANSWERED);
    const session = buildChatSession(CHAT_ID, [QUESTION]);

    applyChatReplyJobStarted(queryClient, {
      kind: 'regenerate',
      response: { job: JOB, session },
      sentFrom: readCachedChatSession(queryClient, CHAT_ID),
    });

    expect(cachedJobs(queryClient)).toEqual([JOB]);
    expect(contentsOf(readCachedChatSession(queryClient, CHAT_ID))).toEqual(ANSWERED);
  });

  it('a job is kept under its own chat', () => {
    const queryClient = openChat(ANSWERED);

    writeChatReplyJob(queryClient, buildReplyJob(OTHER_CHAT_ID, 2));

    expect(cachedJobs(queryClient)).toBeUndefined();
    expect(cachedJobs(queryClient, OTHER_CHAT_ID)).toHaveLength(1);
  });
});

describe('a settled reply job', () => {
  it('a settled job after an applied session update does not read the session, but its preview is stale', () => {
    const fetch = stubFetch();
    const queryClient = openChat([QUESTION]);
    const { queryKey } = chatReplyPromptPreviewQueryOptions(CHAT_ID);
    queryClient.setQueryData<unknown>(queryKey, 'предпросмотр');

    applyChatReplySaved(queryClient, buildChatSession(CHAT_ID, ANSWERED));
    applyChatReplyJobSettled(queryClient, COMPLETED_JOB, { sessionApplied: true });

    expect(contentsOf(readCachedChatSession(queryClient, CHAT_ID))).toEqual(ANSWERED);
    expect(cachedJobs(queryClient)).toEqual([COMPLETED_JOB]);
    expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a saved reply that arrives after a newer rename does not bring the old title back', async () => {
    const saved = buildChatSession(CHAT_ID, ANSWERED);
    const renamed = { ...saved, chat: { ...saved.chat, title: 'Маяк', updatedAt: '2026-12-02T10:00:01.000Z' } };
    const fetch = stubFetch().mockImplementation(async () => Response.json(renamed));
    const queryClient = openChat([QUESTION]);
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), {
      ...renamed,
      messages: buildChatSession(CHAT_ID, [QUESTION]).messages,
    });

    applyChatReplySaved(queryClient, saved);

    expect(readCachedChatSession(queryClient, CHAT_ID)?.chat.title).toBe('Маяк');
    await waitUntilPasses(() => expect(readCachedChatSession(queryClient, CHAT_ID)).toEqual(renamed));
    expect(fetch).toHaveBeenCalled();
  });

  it('a settled job without a session update reads the transcript again', async () => {
    stubFetch().mockImplementation(async () => Response.json(buildChatSession(CHAT_ID, ANSWERED)));
    const queryClient = openChat([QUESTION]);

    applyChatReplyJobSettled(queryClient, COMPLETED_JOB, { sessionApplied: false });

    await waitUntilPasses(() => expect(contentsOf(readCachedChatSession(queryClient, CHAT_ID))).toEqual(ANSWERED));
  });

  it('a job the list no longer calls active settles unreported, and one still running does not', () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), buildChatSession(CHAT_ID, [QUESTION]));
    const isSessionStale = () => queryClient.getQueryState(chatSessionQueryKey(CHAT_ID))?.isInvalidated;
    writeChatReplyJob(queryClient, JOB);

    settleUnreportedChatReplyJob(queryClient, CHAT_ID, JOB.id);
    expect(isSessionStale()).toBe(false);

    writeChatReplyJob(queryClient, COMPLETED_JOB);
    settleUnreportedChatReplyJob(queryClient, CHAT_ID, JOB.id);
    expect(isSessionStale()).toBe(true);
  });
});
