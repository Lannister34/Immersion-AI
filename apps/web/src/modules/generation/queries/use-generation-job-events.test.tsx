import type { GenerationJobDto } from '@immersion/contracts/generation';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useGenerationJobEvents } from './use-generation-job-events';

const CHAT_ID = 'chat-1';
const JOB_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';

const RUNNING_JOB: GenerationJobDto = {
  chatId: CHAT_ID,
  completedAt: null,
  createdAt: '2026-12-04T10:00:00.000Z',
  error: null,
  id: JOB_ID,
  kind: 'chat_reply',
  startedAt: '2026-12-04T10:00:00.000Z',
  status: 'running',
  updatedAt: '2026-12-04T10:00:01.000Z',
};

type Listener = (message: MessageEvent) => void;

class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  onerror: (() => void) | null = null;
  readonly url: string;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.opened.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data: JSON.stringify(data) }));
    }
  }

  fail(): void {
    this.onerror?.();
  }
}

function latestStream(): FakeEventSource {
  const stream = FakeEventSource.opened.at(-1);
  if (stream === undefined) {
    throw new Error('No event stream was opened.');
  }
  return stream;
}

async function failLatestStreamAndWait(ms: number): Promise<void> {
  act(() => latestStream().fail());
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function renderJobEvents(): Promise<{ unmount: () => void }> {
  const rendered = await renderHookWithProviders(() => useGenerationJobEvents(CHAT_ID, JOB_ID));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return rendered;
}

describe('useGenerationJobEvents', () => {
  beforeEach(() => {
    FakeEventSource.opened = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    stubFetch().mockImplementation(() => Promise.resolve(Response.json({ items: [] })));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the event stream of the active job', async () => {
    await renderJobEvents();

    expect(FakeEventSource.opened.map((stream) => stream.url)).toEqual([`/api/generation/jobs/${JOB_ID}/events`]);
  });

  it('a failing event stream reconnects after a doubling delay', async () => {
    await renderJobEvents();

    await failLatestStreamAndWait(999);
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(FakeEventSource.opened[0]?.closed).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(FakeEventSource.opened).toHaveLength(2);

    await failLatestStreamAndWait(1_999);
    expect(FakeEventSource.opened).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(FakeEventSource.opened).toHaveLength(3);

    await failLatestStreamAndWait(3_999);
    expect(FakeEventSource.opened).toHaveLength(3);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(FakeEventSource.opened).toHaveLength(4);
  });

  it('an event on a reopened stream resets the reconnect delay', async () => {
    await renderJobEvents();
    await failLatestStreamAndWait(1_000);
    await failLatestStreamAndWait(2_000);
    expect(FakeEventSource.opened).toHaveLength(3);

    act(() => latestStream().emit('generation.job.snapshot', { job: RUNNING_JOB, type: 'generation.job.snapshot' }));
    await failLatestStreamAndWait(1_000);

    expect(FakeEventSource.opened).toHaveLength(4);
  });

  it('leaving the chat cancels a pending reconnect', async () => {
    const { unmount } = await renderJobEvents();
    act(() => latestStream().fail());

    unmount();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeEventSource.opened).toHaveLength(1);
  });
});
