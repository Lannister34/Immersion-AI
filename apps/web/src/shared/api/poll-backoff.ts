import type { Query } from '@tanstack/react-query';

const MAX_POLL_DELAY_MS = 60_000;

interface SuccessMark {
  dataUpdateCount: number;
  errorUpdateCount: number;
}

type PolledQuery = Pick<Query, 'state'>;

const lastSuccessByQuery = new WeakMap<PolledQuery, SuccessMark>();

function markOf({ dataUpdateCount, errorUpdateCount, status }: Query['state']): SuccessMark {
  if (status === 'success') {
    return { dataUpdateCount, errorUpdateCount };
  }
  if (dataUpdateCount === 0) {
    return { dataUpdateCount, errorUpdateCount: 0 };
  }
  return { dataUpdateCount, errorUpdateCount: Math.max(0, errorUpdateCount - 1) };
}

function failedPollsInRow(query: PolledQuery): number {
  const { state } = query;
  const seen = lastSuccessByQuery.get(query);
  const mark =
    seen !== undefined && state.status !== 'success' && seen.dataUpdateCount === state.dataUpdateCount
      ? seen
      : markOf(state);

  lastSuccessByQuery.set(query, mark);
  return state.errorUpdateCount - mark.errorUpdateCount;
}

export function nextPollDelay(failedInRow: number, baseMs: number): number {
  return Math.min(MAX_POLL_DELAY_MS, baseMs * 2 ** failedInRow);
}

export function pollingInterval(baseMs: number): (query: PolledQuery) => number {
  return (query) => nextPollDelay(failedPollsInRow(query), baseMs);
}
