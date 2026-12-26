import type { SamplerPresetSummary, SettingsSamplerOverview } from '@immersion/contracts/settings';

import { chosenSamplerPreset } from '../../settings';

export interface InheritedSamplerPreset {
  readonly preset: SamplerPresetSummary;
  readonly source: 'model' | 'settings';
}

export function resolveInheritedSamplerPreset(
  sampler: SettingsSamplerOverview | undefined,
  modelName: string | null | undefined,
): InheritedSamplerPreset | null {
  if (!sampler || (modelName === undefined && sampler.modelBindings.length > 0)) return null;

  const boundPresetId = sampler.modelBindings.find((binding) => binding.modelName === modelName)?.presetId ?? null;
  const preset = chosenSamplerPreset(sampler, boundPresetId);
  return preset && { preset, source: preset.id === boundPresetId ? 'model' : 'settings' };
}
