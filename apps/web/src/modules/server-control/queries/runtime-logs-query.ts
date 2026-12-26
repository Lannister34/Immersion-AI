import { queryOptions } from '@tanstack/react-query';

import { getRuntimeLogs } from '../api/get-runtime-logs';

export const runtimeLogsQueryKey = ['runtime', 'logs'] as const;

export function runtimeLogsQueryOptions(launchPid: number | null) {
  return queryOptions({
    queryKey: [...runtimeLogsQueryKey, launchPid],
    queryFn: ({ signal }) => getRuntimeLogs({ signal }),
    staleTime: 0,
    gcTime: 0,
  });
}
