import type { StoredSamplerPresetFixture } from './stored-user-settings-fixture-schema.js';

export type StoredPresetProviderSampling = Pick<
  StoredSamplerPresetFixture,
  'min_p' | 'presence_penalty' | 'rep_pen' | 'rep_pen_range' | 'temperature' | 'top_k' | 'top_p'
>;

export function storedPresetProviderSampling(preset: StoredSamplerPresetFixture): StoredPresetProviderSampling {
  return {
    min_p: preset.min_p,
    presence_penalty: preset.presence_penalty,
    rep_pen: preset.rep_pen,
    rep_pen_range: preset.rep_pen_range,
    temperature: preset.temperature,
    top_k: preset.top_k,
    top_p: preset.top_p,
  };
}
