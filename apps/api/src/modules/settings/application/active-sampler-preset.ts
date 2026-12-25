import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';

export function resolveActiveSamplerPreset(settings: SettingsOverviewResponse): SamplerPresetSummary {
  const activePreset = settings.sampler.presets.find((preset) => preset.id === settings.sampler.activePresetId);

  if (activePreset) {
    return activePreset;
  }

  const fallbackPreset = settings.sampler.presets[0];

  if (!fallbackPreset) {
    throw new Error('Settings overview does not include a sampler preset.');
  }

  return fallbackPreset;
}
