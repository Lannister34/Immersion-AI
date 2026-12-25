import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { UseMutationResult } from '@tanstack/react-query';

export interface SettingsMutationOptions<TResponse> {
  onSuccess?: (response: TResponse) => void;
}

export type SettingsMutation<TResponse, TVariables> = UseMutationResult<
  TResponse,
  Error,
  TVariables,
  SettingsOverviewResponse | undefined
>;
