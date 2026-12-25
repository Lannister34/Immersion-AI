import { describe, expect, it } from 'vitest';

import { samplerPresetFixture } from '../../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../../test-support/settings-overview-fixture.js';
import { resolveSamplerPresetForModel } from './resolve-sampler-preset-for-model.js';

const COLD = samplerPresetFixture({ id: 'холодный', name: 'Холодный' });
const WARM = samplerPresetFixture({ id: 'тёплый', name: 'Тёплый' });

const { sampler: SAMPLER } = settingsOverviewFixture({
  sampler: {
    activePresetId: 'тёплый',
    modelBindingCount: 2,
    modelBindings: [
      { modelName: 'Гемма.gguf', presetId: 'холодный' },
      { modelName: 'Квен-14B.gguf', presetId: 'удалённый' },
    ],
    presets: [COLD, WARM],
  },
});

describe('resolveSamplerPresetForModel', () => {
  it.each(['Гемма.gguf', ' Гемма.gguf '])('a model binding wins over the active preset: "%s"', (modelName) => {
    expect(resolveSamplerPresetForModel(SAMPLER, modelName)).toEqual({
      modelBindingPresetId: 'холодный',
      preset: COLD,
      source: 'model_binding',
    });
  });

  it('a binding to a missing preset falls back to the active preset and still reports the binding', () => {
    expect(resolveSamplerPresetForModel(SAMPLER, 'Квен-14B.gguf')).toEqual({
      modelBindingPresetId: 'удалённый',
      preset: WARM,
      source: 'active_preset',
    });
  });

  it.each([
    ['a model without a binding', 'Фи.gguf'],
    ['a bound name in another case', 'гемма.gguf'],
    ['a model named constructor', 'constructor'],
    ['a blank name', '  '],
    ['no model', null],
  ])('resolves %s to the active preset', (_label, modelName) => {
    expect(resolveSamplerPresetForModel(SAMPLER, modelName)).toEqual({
      modelBindingPresetId: null,
      preset: WARM,
      source: 'active_preset',
    });
  });

  it('takes the first preset when the active one is missing', () => {
    expect(resolveSamplerPresetForModel({ ...SAMPLER, activePresetId: 'удалённый' }, null).preset).toBe(COLD);
  });

  it('refuses a list without presets', () => {
    expect(() => resolveSamplerPresetForModel({ ...SAMPLER, presets: [] }, null)).toThrow(
      'Settings overview does not include a sampler preset.',
    );
  });
});
