import type { ModelBindingMutationResponse, ModelPresetBindingDto } from '@immersion/contracts/settings';

import { deleteModelBinding, upsertModelBinding } from '../api/model-binding';
import type { SettingsMutation, SettingsMutationOptions } from './settings-mutation';
import { useSamplerMutation } from './use-sampler-mutation';

export function useUpsertModelBinding(
  options?: SettingsMutationOptions<ModelBindingMutationResponse>,
): SettingsMutation<ModelBindingMutationResponse, ModelPresetBindingDto> {
  return useSamplerMutation(({ modelName, presetId }) => upsertModelBinding(modelName, { presetId }), options);
}

export function useDeleteModelBinding(): SettingsMutation<ModelBindingMutationResponse, string> {
  return useSamplerMutation((modelName) => deleteModelBinding(modelName));
}
