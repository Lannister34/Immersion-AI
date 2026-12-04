import { environmentManager, isServer, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nextPollDelay, pollingInterval } from './poll-backoff';

interface PollRun {
  callTimes: number[];
  stop: () => void;
}

function startPolling(baseMs: number, outcomes: readonly ('fail' | 'ok')[]): PollRun {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const callTimes: number[] = [];
  const observer = new QueryObserver(client, {
    queryFn: async () => {
      const outcome = outcomes[callTimes.length] ?? 'ok';
      callTimes.push(Date.now());
      if (outcome === 'fail') {
        throw new Error('The API is down.');
      }
      return { checkedAt: Date.now() };
    },
    queryKey: ['poll-backoff', baseMs],
    refetchInterval: pollingInterval(baseMs),
  });
  const unsubscribe = observer.subscribe(() => undefined);

  return {
    callTimes,
    stop: () => {
      unsubscribe();
      client.clear();
    },
  };
}

function gapsBetween(times: readonly number[]): number[] {
  return times.slice(1).map((time, index) => time - (times[index] ?? 0));
}

describe('nextPollDelay', () => {
  it('waits the base interval while polls succeed', () => {
    expect(nextPollDelay(0, 2_500)).toBe(2_500);
  });

  it('doubles per failed poll in a row', () => {
    expect([1, 2, 3].map((failed) => nextPollDelay(failed, 2_500))).toEqual([5_000, 10_000, 20_000]);
  });

  it('never waits longer than a minute', () => {
    expect(nextPollDelay(10, 2_500)).toBe(60_000);
  });
});

describe('pollingInterval', () => {
  let run: PollRun | null = null;

  beforeEach(() => {
    environmentManager.setIsServer(() => false);
    vi.useFakeTimers({ now: 0 });
  });

  afterEach(() => {
    run?.stop();
    run = null;
    vi.useRealTimers();
    environmentManager.setIsServer(() => isServer);
  });

  it('a failing poll doubles its interval up to the cap', async () => {
    run = startPolling(10_000, ['fail', 'fail', 'fail', 'fail', 'fail']);

    await vi.advanceTimersByTimeAsync(20_000 + 40_000 + 60_000 + 60_000);

    expect(gapsBetween(run.callTimes)).toEqual([20_000, 40_000, 60_000, 60_000]);
  });

  it('a successful poll returns to the base interval', async () => {
    run = startPolling(1_000, ['ok', 'fail', 'fail', 'ok', 'ok', 'fail']);

    await vi.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000 + 1_000 + 1_000 + 2_000);

    expect(gapsBetween(run.callTimes)).toEqual([1_000, 2_000, 4_000, 1_000, 1_000, 2_000]);
  });
});
