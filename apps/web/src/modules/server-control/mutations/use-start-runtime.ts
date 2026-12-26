import type { RuntimeOverviewResponse, RuntimeStartCommand } from '@immersion/contracts/runtime';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';

import { startRuntime } from '../api/start-runtime';
import { runtimeLogsQueryKey } from '../queries/runtime-logs-query';
import { runtimeOverviewQueryKey } from '../queries/runtime-overview-query';

const startRuntimeMutationKey = ['runtime', 'start'] as const;

export interface StartRuntime {
  error: Error | null;
  isAnyStartPending: boolean;
  isPending: boolean;
  start: (command: RuntimeStartCommand) => void;
}

export function useStartRuntime(): StartRuntime {
  const queryClient = useQueryClient();
  const isAnyStartPending = useIsMutating({ mutationKey: startRuntimeMutationKey }) > 0;
  const { error, isPending, mutate } = useMutation({
    mutationFn: (command: RuntimeStartCommand) => startRuntime(command),
    mutationKey: startRuntimeMutationKey,
    onSuccess: (overview: RuntimeOverviewResponse) => {
      queryClient.setQueryData(runtimeOverviewQueryKey, overview);
    },
    onSettled: () => {
      void queryClient.resetQueries({ queryKey: runtimeLogsQueryKey });
    },
  });

  return { error, isAnyStartPending, isPending, start: (command) => mutate(command) };
}
