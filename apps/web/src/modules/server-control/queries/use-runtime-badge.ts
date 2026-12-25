import { useQuery } from '@tanstack/react-query';

import { pollingInterval } from '../../../shared/api/poll-backoff';
import { type RuntimeBadge, toRuntimeBadge } from '../view-models/runtime-badge';
import { runtimeOverviewQueryOptions } from './runtime-overview-query';

const pollRuntimeOverview = pollingInterval(5_000);

export function useRuntimeBadge(): RuntimeBadge {
  const { data, isError } = useQuery({ ...runtimeOverviewQueryOptions(), refetchInterval: pollRuntimeOverview });

  return toRuntimeBadge({ overview: data, overviewFailed: isError });
}
