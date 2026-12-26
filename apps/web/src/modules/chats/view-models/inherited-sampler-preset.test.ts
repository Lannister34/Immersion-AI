import type { SettingsSamplerOverview } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { buildSamplerPreset } from '../../../test-support/sampler-preset-fixture';
import { resolveInheritedSamplerPreset } from './inherited-sampler-preset';

const COLD = buildSamplerPreset({ id: 'холодный', name: 'Холодный' });
const WARM = buildSamplerPreset({ id: 'тёплый', name: 'Тёплый' });
const SAMPLER: SettingsSamplerOverview = {
  activePresetId: 'тёплый',
  modelBindingCount: 2,
  modelBindings: [
    { modelName: 'Гемма.gguf', presetId: 'холодный' },
    { modelName: 'Квен-14B.gguf', presetId: 'удалённый' },
  ],
  presets: [COLD, WARM],
};

describe('resolveInheritedSamplerPreset', () => {
  it('takes the preset bound to the model before the active one', () => {
    expect(resolveInheritedSamplerPreset(SAMPLER, 'Гемма.gguf')).toEqual({ preset: COLD, source: 'model' });
  });

  it.each([
    ['a model bound to a deleted preset', 'Квен-14B.gguf'],
    ['a model without a binding', 'Фи.gguf'],
    ['a bound name in another case', 'гемма.gguf'],
    ['no model', null],
  ])('takes the active preset for %s', (_label, modelName) => {
    expect(resolveInheritedSamplerPreset(SAMPLER, modelName)).toEqual({ preset: WARM, source: 'settings' });
  });

  it('takes the first preset when the active one is missing', () => {
    const inherited = resolveInheritedSamplerPreset({ ...SAMPLER, activePresetId: 'удалённый' }, null);

    expect(inherited).toEqual({ preset: COLD, source: 'settings' });
  });

  it('knows nothing before the model is known, unless no model has a preset of its own', () => {
    expect(resolveInheritedSamplerPreset(SAMPLER, undefined)).toBeNull();
    expect(resolveInheritedSamplerPreset({ ...SAMPLER, modelBindingCount: 0, modelBindings: [] }, undefined)).toEqual({
      preset: WARM,
      source: 'settings',
    });
  });

  it('knows nothing before the settings are read or when they list no preset', () => {
    expect(resolveInheritedSamplerPreset(undefined, 'Гемма.gguf')).toBeNull();
    expect(resolveInheritedSamplerPreset({ ...SAMPLER, presets: [] }, null)).toBeNull();
  });
});
