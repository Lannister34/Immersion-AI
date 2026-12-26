import { describe, expect, it } from 'vitest';

import { buildSamplerPreset } from '../../../test-support/sampler-preset-fixture';
import { INHERITED_SAMPLER_PRESET, type SamplerPresetChoice } from './sampler-preset-choice';
import { samplerPresetOptionValue, toSamplerPresetOptions } from './sampler-preset-options';

const WARM = buildSamplerPreset({ id: 'тёплый', name: 'Тёплый' });
const NAMED_INHERIT = buildSamplerPreset({ id: 'inherit', name: 'Странный' });
const PRESETS = [WARM, NAMED_INHERIT];
const INHERITED = { preset: WARM, source: 'active_preset' } as const;

function pinned(presetId: string): SamplerPresetChoice {
  return { kind: 'pinned', presetId };
}

describe('toSamplerPresetOptions', () => {
  it('the inherit option is labelled with the inherited preset, which keeps an option of its own', () => {
    const options = toSamplerPresetOptions({ choice: pinned(WARM.id), inherited: INHERITED, presets: PRESETS });

    expect(options.map(({ choice, label }) => ({ choice, label }))).toEqual([
      { choice: INHERITED_SAMPLER_PRESET, label: 'Тёплый — из настроек' },
      { choice: pinned('тёплый'), label: 'Тёплый' },
      { choice: pinned('inherit'), label: 'Странный' },
    ]);
  });

  it('gives every choice a value of its own, also for a preset whose id reads as inherit', () => {
    const options = toSamplerPresetOptions({
      choice: INHERITED_SAMPLER_PRESET,
      inherited: { preset: NAMED_INHERIT, source: 'model_binding' },
      presets: PRESETS,
    });

    expect(options[0]?.label).toBe('Странный — от модели');
    expect(new Set(options.map(({ value }) => value)).size).toBe(options.length);
    expect(options.map(({ choice, value }) => value === samplerPresetOptionValue(choice))).toEqual([true, true, true]);
  });

  it('names neither a preset nor a source before the inherited one is known', () => {
    const [inherit] = toSamplerPresetOptions({ choice: INHERITED_SAMPLER_PRESET, inherited: null, presets: PRESETS });

    expect(inherit?.label).toBe('Наследуемая предустановка');
  });

  it.each([
    ['not read yet', undefined, 'Закреплена за чатом'],
    ['without it', PRESETS, 'Предустановка не найдена'],
  ])('offers the pinned preset while the list is %s', (_label, presets, label) => {
    const options = toSamplerPresetOptions({ choice: pinned('удалённый'), inherited: null, presets });

    expect(options[1]).toMatchObject({ choice: pinned('удалённый'), label });
  });
});
