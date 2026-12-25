import { queryOptions } from '@tanstack/react-query';

import { pollingInterval } from '../../../shared/api/poll-backoff';
import { getGenerationReadiness } from '../api/get-generation-readiness';
import { refetchOutdatedPromptPreviews } from './refetch-outdated-prompt-previews';

const POLL_INTERVAL_MS = 2_500;

export const generationReadinessQueryKey = ['generation', 'readiness'] as const;

export function generationReadinessQueryOptions() {
  return queryOptions({
    queryKey: generationReadinessQueryKey,
    queryFn: async ({ client, signal }) => {
      const readiness = await getGenerationReadiness({ signal });
      refetchOutdatedPromptPreviews(client, readiness);

      return readiness;
    },
    refetchInterval: pollingInterval(POLL_INTERVAL_MS),
  });
}
