import type { UpdateSettingsProfileCommand, UpdateSettingsProfileResponse } from '@immersion/contracts/settings';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { updateSettingsProfile } from '../api/update-settings-profile';
import { applySettingsSnapshot, readCachedSettingsOverview } from '../queries/settings-overview-cache';
import type { SettingsMutation, SettingsMutationOptions } from './settings-mutation';

export function useUpdateSettingsProfile(
  options: SettingsMutationOptions<UpdateSettingsProfileResponse> = {},
): SettingsMutation<UpdateSettingsProfileResponse, UpdateSettingsProfileCommand> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (command: UpdateSettingsProfileCommand) => updateSettingsProfile(command),
    onMutate: () => readCachedSettingsOverview(queryClient),
    onSuccess: async (response, _command, sentFrom) => {
      options.onSuccess?.(response);
      await applySettingsSnapshot(queryClient, { profile: response.profile }, sentFrom);
    },
  });
}
