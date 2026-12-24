import { SamplerPresetInputSchema } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { samplerPresetFixture } from '../../../test-support/sampler-preset-fixture.js';
import { DEFAULT_SAMPLER_PRESET } from './default-sampler-preset.js';
import { LastSamplerPresetError } from './last-sampler-preset-error.js';
import { ModelBindingNotFoundError } from './model-binding-not-found-error.js';
import { SamplerPresetNotFoundError } from './sampler-preset-not-found-error.js';
import {
  bindModel,
  chooseSamplerPreset,
  getActivePresetId,
  getTakenPresetIds,
  removeSamplerPreset,
  replaceSamplerPreset,
  resolveSamplerPresetForModel,
  type SamplerSettings,
  unbindModel,
} from './sampler-settings.js';

const WARM = samplerPresetFixture({ id: 'тёплый', name: 'Тёплый' });
const COLD = samplerPresetFixture({ id: 'холодный', name: 'Холодный' });

const SETTINGS: SamplerSettings = {
  presets: [WARM, COLD],
  nonPresetEntryIds: new Set(['безымянный']),
  chosenPresetId: 'тёплый',
  modelBindings: new Map([
    ['Квен-14B.gguf', 'тёплый'],
    ['Гемма.gguf', 'холодный'],
  ]),
};

describe('sampler settings transitions', () => {
  it('refuses to delete the last preset', () => {
    expect(() => removeSamplerPreset({ ...SETTINGS, presets: [WARM] }, 'тёплый')).toThrow(LastSamplerPresetError);
  });

  it('reassigns the active preset and drops its bindings on delete', () => {
    expect(removeSamplerPreset(SETTINGS, 'тёплый')).toEqual({
      presets: [COLD],
      nonPresetEntryIds: new Set(['безымянный']),
      chosenPresetId: 'холодный',
      modelBindings: new Map([['Гемма.gguf', 'холодный']]),
    });
  });

  it('keeps the active preset when another one is deleted', () => {
    expect(getActivePresetId(removeSamplerPreset(SETTINGS, 'холодный'))).toBe('тёплый');
  });

  it('falls back to the first preset while none is chosen', () => {
    expect(getActivePresetId({ ...SETTINGS, chosenPresetId: null })).toBe('тёплый');
  });

  it('answers not found for a preset it does not have', () => {
    const missing = samplerPresetFixture({ id: 'constructor' });

    expect(() => replaceSamplerPreset(SETTINGS, missing)).toThrow(SamplerPresetNotFoundError);
    expect(() => removeSamplerPreset(SETTINGS, 'constructor')).toThrow(SamplerPresetNotFoundError);
    expect(() => chooseSamplerPreset(SETTINGS, 'constructor')).toThrow(SamplerPresetNotFoundError);
    expect(() => bindModel(SETTINGS, 'Квен-14B.gguf', 'constructor')).toThrow(SamplerPresetNotFoundError);
  });

  it.each([
    'constructor',
    '__proto__',
    'toString',
  ])('answers not found for deleting a binding named %s', (modelName) => {
    expect(() => unbindModel(SETTINGS, modelName)).toThrow(ModelBindingNotFoundError);
  });

  it('rejects a blank model name in a binding', () => {
    expect(() => bindModel(SETTINGS, '  ', 'холодный')).toThrow(ModelBindingNotFoundError);
  });

  it('counts the ids of stored entries that are not presets as taken', () => {
    expect(getTakenPresetIds(SETTINGS)).toEqual(new Set(['тёплый', 'холодный', 'безымянный']));
  });

  it.each([
    ['its bound preset', 'Гемма.gguf', 'холодный'],
    ['its bound preset for a name with surrounding spaces', ' Гемма.gguf ', 'холодный'],
    ['the active preset for a model without a binding', 'Фи.gguf', 'тёплый'],
    ['the active preset for a model named constructor', 'constructor', 'тёплый'],
    ['the active preset for a blank name', '  ', 'тёплый'],
    ['the active preset without a model', null, 'тёплый'],
  ])('resolves a model to %s', (_label, modelName, presetId) => {
    expect(resolveSamplerPresetForModel(SETTINGS, modelName).id).toBe(presetId);
  });

  it('keeps the Default preset a valid preset input', () => {
    expect(SamplerPresetInputSchema.safeParse(DEFAULT_SAMPLER_PRESET).success).toBe(true);
  });
});
