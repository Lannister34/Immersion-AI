import type { RuntimeOverviewResponse, RuntimeStartCommand } from '@immersion/contracts/runtime';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { stopRuntime } from '../api/stop-runtime';
import { runtimeOverviewQueryKey } from '../queries/runtime-overview-query';
import { useStartRuntime } from './use-start-runtime';

export interface RuntimeControls {
  errorMessage: string | null;
  isStarting: boolean;
  isStopping: boolean;
  start: (command: RuntimeStartCommand) => void;
  stop: () => void;
}

export function useRuntimeControls(): RuntimeControls {
  const queryClient = useQueryClient();
  const { error: startError, isAnyStartPending, start } = useStartRuntime();
  const stopMutation = useMutation({
    mutationFn: () => stopRuntime(),
    onSuccess: (overview: RuntimeOverviewResponse) => {
      queryClient.setQueryData(runtimeOverviewQueryKey, overview);
    },
  });

  let errorMessage: string | null = null;
  if (startError) {
    errorMessage = getApiErrorMessage(startError, 'Не удалось запустить модель.');
  } else if (stopMutation.error) {
    errorMessage = getApiErrorMessage(stopMutation.error, 'Не удалось остановить сервер.');
  }

  return {
    errorMessage,
    isStarting: isAnyStartPending,
    isStopping: stopMutation.isPending,
    start,
    stop: () => stopMutation.mutate(),
  };
}
