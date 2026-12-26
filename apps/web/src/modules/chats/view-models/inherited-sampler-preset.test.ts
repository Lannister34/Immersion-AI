import { describe, expect, it } from 'vitest';

import { buildSamplerPreset } from '../../../test-support/sampler-preset-fixture';
import { findInheritedSamplerPreset } from './inherited-sampler-preset';

const COLD = buildSamplerPreset({ id: 'холодный', name: 'Холодный' });
const WARM = buildSamplerPreset({ id: 'тёплый', name: 'Тёплый' });
const PRESETS = [COLD, WARM];

describe('findInheritedSamplerPreset', () => {
  it.each(['active_preset', 'model_binding'] as const)('takes the reported preset with its source %s', (source) => {
    expect(findInheritedSamplerPreset({ id: 'тёплый', source }, PRESETS)).toEqual({ preset: WARM, source });
  });

  it('puts no other preset in place of a reported one that the settings do not list', () => {
    expect(findInheritedSamplerPreset({ id: 'удалённый', source: 'model_binding' }, PRESETS)).toBeNull();
    expect(findInheritedSamplerPreset({ id: 'тёплый', source: 'active_preset' }, [])).toBeNull();
  });

  it('knows nothing before the prompt preview or the settings are read', () => {
    expect(findInheritedSamplerPreset(undefined, PRESETS)).toBeNull();
    expect(findInheritedSamplerPreset({ id: 'тёплый', source: 'active_preset' }, undefined)).toBeNull();
  });
});
