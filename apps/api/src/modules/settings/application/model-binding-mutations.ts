import type { ModelBindingMutationResponse } from '@immersion/contracts/settings';

import { bindModel, unbindModel } from '../domain/sampler-settings.js';
import type { SamplerSettingsStore } from './sampler-settings-store.js';
import { toSettingsSamplerOverview } from './settings-sampler-overview.js';

export interface ModelBindingMutationDependencies {
  readonly samplerSettings: Pick<SamplerSettingsStore, 'update'>;
}

export async function upsertModelBinding(
  modelName: string,
  presetId: string,
  { samplerSettings }: ModelBindingMutationDependencies,
): Promise<ModelBindingMutationResponse> {
  const updated = await samplerSettings.update((current) => bindModel(current, modelName, presetId));

  return { sampler: toSettingsSamplerOverview(updated) };
}

export async function deleteModelBinding(
  modelName: string,
  { samplerSettings }: ModelBindingMutationDependencies,
): Promise<ModelBindingMutationResponse> {
  const updated = await samplerSettings.update((current) => unbindModel(current, modelName));

  return { sampler: toSettingsSamplerOverview(updated) };
}
