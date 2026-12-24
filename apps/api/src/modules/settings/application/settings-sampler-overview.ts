import type { SettingsSamplerOverview } from '@immersion/contracts/settings';

import { getActivePresetId, type SamplerSettings } from '../domain/sampler-settings.js';

export function toSettingsSamplerOverview(settings: SamplerSettings): SettingsSamplerOverview {
  return {
    activePresetId: getActivePresetId(settings),
    modelBindings: Array.from(settings.modelBindings, ([modelName, presetId]) => ({ modelName, presetId })),
    presets: [...settings.presets],
    modelBindingCount: settings.modelBindings.size,
  };
}
