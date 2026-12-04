import { queryOptions } from '@tanstack/react-query';

import { pollingInterval } from '../../../shared/api/poll-backoff';
import { getGenerationReadiness } from '../api/get-generation-readiness';

const POLL_INTERVAL_MS = 2_500;

export const generationReadinessQueryKey = ['generation', 'readiness'] as const;

export function generationReadinessQueryOptions() {
  return queryOptions({
    queryKey: generationReadinessQueryKey,
    queryFn: ({ signal }) => getGenerationReadiness({ signal }),
    refetchInterval: pollingInterval(POLL_INTERVAL_MS),
  });
}
