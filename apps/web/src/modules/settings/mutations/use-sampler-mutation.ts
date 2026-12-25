import type { SettingsSamplerOverview } from '@immersion/contracts/settings';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { applySettingsSnapshot, readCachedSettingsOverview } from '../queries/settings-overview-cache';
import type { SettingsMutation, SettingsMutationOptions } from './settings-mutation';

interface SamplerSnapshot {
  sampler: SettingsSamplerOverview;
}

export function useSamplerMutation<TResponse extends SamplerSnapshot, TVariables>(
  send: (variables: TVariables) => Promise<TResponse>,
  options: SettingsMutationOptions<TResponse> = {},
): SettingsMutation<TResponse, TVariables> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: TVariables) => send(variables),
    onMutate: () => readCachedSettingsOverview(queryClient),
    onSuccess: async (response, _variables, sentFrom) => {
      await applySettingsSnapshot(queryClient, { sampler: response.sampler }, sentFrom);
      options.onSuccess?.(response);
    },
  });
}
