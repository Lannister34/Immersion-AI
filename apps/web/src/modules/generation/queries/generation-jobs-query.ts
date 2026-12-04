import { queryOptions } from '@tanstack/react-query';

import { pollingInterval } from '../../../shared/api/poll-backoff';
import { listGenerationJobs } from '../api/list-generation-jobs';

const POLL_INTERVAL_MS = 5_000;

export const generationJobsQueryKey = ['generation', 'jobs'] as const;

export function chatGenerationJobsQueryKey(chatId: string) {
  return [...generationJobsQueryKey, 'chat', chatId] as const;
}

export function chatGenerationJobsQueryOptions(chatId: string) {
  return queryOptions({
    queryKey: chatGenerationJobsQueryKey(chatId),
    queryFn: ({ signal }) => listGenerationJobs({ chatId }, { signal }),
    refetchInterval: pollingInterval(POLL_INTERVAL_MS),
  });
}
