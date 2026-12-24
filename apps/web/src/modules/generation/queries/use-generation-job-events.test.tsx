import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '../../../shared/api/app-api-client';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { buildRunningJob } from '../../../test-support/generation-job-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { type EventSourceStub, stubEventSource } from '../../../test-support/stub-event-source';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatSessionQueryOptions } from '../../chats/queries/chat-session-query';
import { createStreamedReplyStore, type StreamedReplyStore } from './streamed-reply-store';
import { type GenerationJobConnection, useGenerationJobEvents } from './use-generation-job-events';

const CHAT_ID = 'chat-1';
const JOB_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';

const NEXT_JOB_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const RUNNING_JOB = buildRunningJob(CHAT_ID, JOB_ID);

let eventSources: EventSourceStub;

async function failLatestStreamAndWait(ms: number): Promise<void> {
  act(() => eventSources.latest().fail());
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

interface RenderedJobEvents {
  connection: () => GenerationJobConnection;
  store: StreamedReplyStore;
  unmount: () => void;
  watch: (jobId: string | undefined) => void;
}

interface WatchedJob {
  jobId: string | undefined;
}

async function renderJobEvents(): Promise<RenderedJobEvents> {
  const initialProps: WatchedJob = { jobId: JOB_ID };
  const store = createStreamedReplyStore();
  const { rerender, result, unmount } = await renderHookWithProviders(
    ({ jobId }: WatchedJob) => useGenerationJobEvents(CHAT_ID, jobId, store),
    { initialProps },
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return { connection: () => result.current, store, unmount, watch: (jobId) => rerender({ jobId }) };
}

describe('useGenerationJobEvents', () => {
  beforeEach(() => {
    eventSources = stubEventSource();
    stubFetch().mockImplementation(() => Promise.resolve(Response.json({ items: [] })));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the event stream of the active job', async () => {
    await renderJobEvents();

    expect(eventSources.opened.map((stream) => stream.url)).toEqual([
      apiClient.url(`/api/generation/jobs/${JOB_ID}/events`),
    ]);
  });

  it('a failing event stream reconnects after a doubling delay', async () => {
    await renderJobEvents();

    await failLatestStreamAndWait(999);
    expect(eventSources.opened).toHaveLength(1);
    expect(eventSources.opened[0]?.isClosed).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(eventSources.opened).toHaveLength(2);

    await failLatestStreamAndWait(1_999);
    expect(eventSources.opened).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(eventSources.opened).toHaveLength(3);

    await failLatestStreamAndWait(3_999);
    expect(eventSources.opened).toHaveLength(3);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(eventSources.opened).toHaveLength(4);
  });

  it('an event on a reopened stream resets the reconnect delay', async () => {
    await renderJobEvents();
    await failLatestStreamAndWait(1_000);
    await failLatestStreamAndWait(2_000);
    expect(eventSources.opened).toHaveLength(3);

    act(() => eventSources.latest().emit('generation.job.snapshot', { job: RUNNING_JOB }));
    await failLatestStreamAndWait(1_000);

    expect(eventSources.opened).toHaveLength(4);
  });

  it('leaving the chat cancels a pending reconnect', async () => {
    const { unmount } = await renderJobEvents();
    act(() => eventSources.latest().fail());

    unmount();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(eventSources.opened).toHaveLength(1);
  });

  it('re-rendering keeps the same stream open', async () => {
    const { watch } = await renderJobEvents();

    watch(JOB_ID);

    expect(eventSources.opened).toHaveLength(1);
    expect(eventSources.latest().isClosed).toBe(false);
  });

  it('switching to another job closes the previous stream', async () => {
    const { watch } = await renderJobEvents();

    watch(NEXT_JOB_ID);

    expect(eventSources.opened.map((stream) => stream.isClosed)).toEqual([true, false]);
    expect(eventSources.latest().url).toContain(NEXT_JOB_ID);
  });

  it('a failed stream counts as lost until a reopened one delivers an event', async () => {
    const { connection } = await renderJobEvents();
    expect(connection().isLost).toBe(false);

    await failLatestStreamAndWait(1_000);
    expect(eventSources.opened).toHaveLength(2);
    expect(connection().isLost).toBe(true);

    act(() => eventSources.latest().emit('generation.job.snapshot', { job: RUNNING_JOB }));
    expect(connection().isLost).toBe(false);
  });

  it('a lost stream of one job says nothing about the next job or about no job', async () => {
    const { connection, watch } = await renderJobEvents();
    act(() => eventSources.latest().fail());
    expect(connection().isLost).toBe(true);

    watch(undefined);
    expect(connection().isLost).toBe(false);

    watch(NEXT_JOB_ID);
    expect(connection().isLost).toBe(false);
  });

  it('the final job event refreshes the transcript while the job is still watched', async () => {
    let transcript = ['Что на маяке?'];
    stubFetch().mockImplementation(async () => Response.json(buildChatSession(CHAT_ID, transcript)));
    const store = createStreamedReplyStore();
    const { result } = await renderHookWithProviders(() => {
      useGenerationJobEvents(CHAT_ID, JOB_ID, store);
      return useQuery(chatSessionQueryOptions(CHAT_ID));
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    transcript = ['Что на маяке?', 'Сохранённая часть ответа'];
    act(() => eventSources.latest().emit('generation.job.updated', { job: { ...RUNNING_JOB, status: 'failed' } }));

    await waitFor(() => expect(result.current.data?.messages.map((message) => message.content)).toEqual(transcript));
  });

  it('a malformed event is reported without its content and the stream goes on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { store } = await renderJobEvents();

    act(() => {
      eventSources.latest().emitText('chat.reply.delta', '{"delta":"Тайна маяка');
      eventSources.latest().emit('chat.reply.delta', { channel: 'reply', delta: 'Привет', job: RUNNING_JOB });
    });

    expect(warn.mock.calls).toEqual([
      [`Skipped a malformed chat.reply.delta event of generation job ${JOB_ID}: the data is not JSON.`],
    ]);
    expect(store.read().reply).toBe('Привет');
    expect(eventSources.opened).toHaveLength(1);
    expect(eventSources.latest().isClosed).toBe(false);
  });
});
