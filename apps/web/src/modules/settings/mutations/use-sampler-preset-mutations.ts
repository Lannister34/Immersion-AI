import type {
  CreateSamplerPresetCommand,
  DeleteSamplerPresetResponse,
  SamplerPresetMutationResponse,
  SetActiveSamplerPresetResponse,
  UpdateSamplerPresetCommand,
} from '@immersion/contracts/settings';

import {
  createSamplerPreset,
  deleteSamplerPreset,
  setActiveSamplerPreset,
  updateSamplerPreset,
} from '../api/sampler-preset';
import type { SettingsMutation, SettingsMutationOptions } from './settings-mutation';
import { useSamplerMutation } from './use-sampler-mutation';

export function useCreateSamplerPreset(
  options?: SettingsMutationOptions<SamplerPresetMutationResponse>,
): SettingsMutation<SamplerPresetMutationResponse, CreateSamplerPresetCommand> {
  return useSamplerMutation((command) => createSamplerPreset(command), options);
}

interface UpdateSamplerPresetVariables {
  presetId: string;
  command: UpdateSamplerPresetCommand;
}

export function useUpdateSamplerPreset(
  options?: SettingsMutationOptions<SamplerPresetMutationResponse>,
): SettingsMutation<SamplerPresetMutationResponse, UpdateSamplerPresetVariables> {
  return useSamplerMutation(({ presetId, command }) => updateSamplerPreset(presetId, command), options);
}

export function useDeleteSamplerPreset(
  options?: SettingsMutationOptions<DeleteSamplerPresetResponse>,
): SettingsMutation<DeleteSamplerPresetResponse, string> {
  return useSamplerMutation((presetId) => deleteSamplerPreset(presetId), options);
}

export function useSetActiveSamplerPreset(): SettingsMutation<SetActiveSamplerPresetResponse, string> {
  return useSamplerMutation((presetId) => setActiveSamplerPreset({ presetId }));
}
