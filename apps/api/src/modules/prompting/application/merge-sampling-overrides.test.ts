import type { SamplingOverrides, SamplingParameters } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { chatGenerationSettingsFixture } from '../../../test-support/chat-generation-settings-fixture.js';
import { samplerPresetFixture } from '../../../test-support/sampler-preset-fixture.js';
import { mergeSamplingOverrides } from './merge-sampling-overrides.js';

const PRESET_SAMPLING: SamplingParameters = {
  contextTrimStrategy: 'trim_middle',
  maxContextLength: 4096,
  maxTokens: 500,
  minP: 0.03,
  presencePenalty: 0.1,
  repeatPenalty: 1.1,
  repeatPenaltyRange: 1024,
  temperature: 0.4,
  topK: 20,
  topP: 0.9,
};
const PRESET = samplerPresetFixture({ ...PRESET_SAMPLING, id: 'пресет', name: 'Пресет' });

const EVERY_OVERRIDE: SamplingParameters = {
  contextTrimStrategy: 'trim_start',
  maxContextLength: 0,
  maxTokens: 'unlimited',
  minP: 0,
  presencePenalty: 0,
  repeatPenalty: 0,
  repeatPenaltyRange: 0,
  temperature: 0,
  topK: 0,
  topP: 0,
};
const { sampling: NO_OVERRIDES } = chatGenerationSettingsFixture();

describe('mergeSamplingOverrides', () => {
  it.each<[string, Partial<SamplingOverrides>, SamplingParameters]>([
    ['none', {}, PRESET_SAMPLING],
    ['some', { temperature: 0, topK: 33 }, { ...PRESET_SAMPLING, temperature: 0, topK: 33 }],
    ['every one, zeros and unlimited included', EVERY_OVERRIDE, EVERY_OVERRIDE],
  ])('an override wins only where it is not null: %s', (_label, overrides, sampling) => {
    expect(mergeSamplingOverrides(PRESET, { ...NO_OVERRIDES, ...overrides }).sampling).toEqual(sampling);
  });

  it('flags exactly the overridden keys', () => {
    const { appliedOverrides } = mergeSamplingOverrides(PRESET, {
      ...NO_OVERRIDES,
      maxTokens: 'unlimited',
      minP: 0,
    });

    expect(appliedOverrides).toEqual({
      contextTrimStrategy: false,
      maxContextLength: false,
      maxTokens: true,
      minP: true,
      presencePenalty: false,
      repeatPenalty: false,
      repeatPenaltyRange: false,
      temperature: false,
      topK: false,
      topP: false,
    });
  });
});
