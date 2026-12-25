import type { SamplerPresetSummary, SettingsSamplerOverview } from '@immersion/contracts/settings';

export interface SamplerPresetResolution {
  readonly modelBindingPresetId: string | null;
  readonly preset: SamplerPresetSummary;
  readonly source: 'active_preset' | 'model_binding';
}

function resolveActiveSamplerPreset(sampler: SettingsSamplerOverview): SamplerPresetSummary {
  const activePreset = sampler.presets.find((preset) => preset.id === sampler.activePresetId) ?? sampler.presets[0];

  if (!activePreset) {
    throw new Error('Settings overview does not include a sampler preset.');
  }

  return activePreset;
}

export function resolveSamplerPresetForModel(
  sampler: SettingsSamplerOverview,
  modelName: string | null,
): SamplerPresetResolution {
  const boundModelName = modelName?.trim();
  const binding = boundModelName
    ? sampler.modelBindings.find((candidate) => candidate.modelName === boundModelName)
    : undefined;
  const boundPreset = binding && sampler.presets.find((preset) => preset.id === binding.presetId);

  if (binding && boundPreset) {
    return { modelBindingPresetId: binding.presetId, preset: boundPreset, source: 'model_binding' };
  }

  return {
    modelBindingPresetId: binding?.presetId ?? null,
    preset: resolveActiveSamplerPreset(sampler),
    source: 'active_preset',
  };
}
