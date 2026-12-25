import {
  DEFAULT_SAMPLING_PARAMETERS,
  type SamplerPresetSummary,
  type SettingsSamplerOverview,
} from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { chosenSamplerPreset } from './chosen-sampler-preset';

function presetNamed(id: string): SamplerPresetSummary {
  return { ...DEFAULT_SAMPLING_PARAMETERS, id, name: `Пресет ${id}` };
}

function samplerOf(activePresetId: string, ...ids: string[]): SettingsSamplerOverview {
  return { activePresetId, modelBindingCount: 0, modelBindings: [], presets: ids.map(presetNamed) };
}

describe('chosenSamplerPreset', () => {
  it('is the chosen preset while it exists', () => {
    expect(chosenSamplerPreset(samplerOf('b', 'a', 'b', 'c'), 'c')?.id).toBe('c');
  });

  it('is the active preset when nothing is chosen or the chosen one is gone', () => {
    expect(chosenSamplerPreset(samplerOf('b', 'a', 'b'), null)?.id).toBe('b');
    expect(chosenSamplerPreset(samplerOf('b', 'a', 'b'), 'c')?.id).toBe('b');
  });

  it('is the first preset when the active id names no preset, and nothing when there are none', () => {
    expect(chosenSamplerPreset(samplerOf('удалён', 'a', 'b'), null)?.id).toBe('a');
    expect(chosenSamplerPreset(samplerOf(''), null)).toBeNull();
  });
});
