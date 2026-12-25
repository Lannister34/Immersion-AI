import type {
  PatchProviderSettingsCommand,
  ProviderMode,
  ProviderSettingsSnapshot,
} from '@immersion/contracts/providers';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { invalidateChatSessionDerivedQueries } from '../../chats/data';
import { generationReadinessQueryKey } from '../../generation';
import { saveProviderSettings } from '../api/save-provider-settings';
import { providerSettingsQueryKey } from '../queries/provider-settings-query';

export interface ProviderSettingsControls {
  changeMode: (mode: ProviderMode) => Promise<void>;
  isSaving: boolean;
  modeChangeError: string | null;
  save: (command: PatchProviderSettingsCommand) => Promise<ProviderSettingsSnapshot>;
}

export function useProviderSettingsControls(activeMode: ProviderMode | undefined): ProviderSettingsControls {
  const queryClient = useQueryClient();
  const [modeChangeError, setModeChangeError] = useState<string | null>(null);
  const { isPending, mutateAsync } = useMutation({
    mutationFn: (command: PatchProviderSettingsCommand) => saveProviderSettings(command),
    onSuccess: async (snapshot) => {
      await queryClient.cancelQueries({ queryKey: providerSettingsQueryKey });
      queryClient.setQueryData(providerSettingsQueryKey, snapshot);
      void queryClient.invalidateQueries({ queryKey: generationReadinessQueryKey });
      void invalidateChatSessionDerivedQueries(queryClient);
    },
  });

  const changeMode = async (mode: ProviderMode) => {
    if (activeMode === undefined || mode === activeMode || isPending) return;
    setModeChangeError(null);
    try {
      await mutateAsync({ mode });
    } catch (error) {
      setModeChangeError(getApiErrorMessage(error, 'Не удалось переключить режим провайдера.'));
    }
  };

  return { changeMode, isSaving: isPending, modeChangeError, save: (command) => mutateAsync(command) };
}
