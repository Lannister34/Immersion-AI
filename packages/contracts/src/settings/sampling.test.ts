import { describe, expect, it } from 'vitest';

import { SamplerPresetInputSchema, SamplerPresetSummarySchema } from './overview.js';
import {
  DEFAULT_SAMPLING_PARAMETERS,
  ProviderSamplingParametersSchema,
  SamplingOverrideFlagsSchema,
  SamplingOverridesSchema,
  SamplingParameterSchemas,
  SamplingParametersSchema,
} from './sampling.js';

const BOUNDS = [
  { key: 'maxContextLength', minimum: 0, maximum: 10_000_000, step: 1 },
  { key: 'maxTokens', minimum: 1, maximum: 10_000_000, step: 1 },
  { key: 'minP', minimum: 0, maximum: 1, step: 0.001 },
  { key: 'presencePenalty', minimum: -5, maximum: 5, step: 0.001 },
  { key: 'repeatPenalty', minimum: 0, maximum: 10, step: 0.001 },
  { key: 'repeatPenaltyRange', minimum: 0, maximum: 10_000_000, step: 1 },
  { key: 'temperature', minimum: 0, maximum: 10, step: 0.001 },
  { key: 'topK', minimum: 0, maximum: 10_000, step: 1 },
  { key: 'topP', minimum: 0, maximum: 1, step: 0.001 },
] as const;

const NO_OVERRIDES = {
  contextTrimStrategy: null,
  maxContextLength: null,
  maxTokens: null,
  minP: null,
  presencePenalty: null,
  repeatPenalty: null,
  repeatPenaltyRange: null,
  temperature: null,
  topK: null,
  topP: null,
};

const SCHEMAS = [
  { base: DEFAULT_SAMPLING_PARAMETERS, name: 'the sampling parameters', schema: SamplingParametersSchema },
  { base: { ...DEFAULT_SAMPLING_PARAMETERS, name: 'Ночной' }, name: 'the preset', schema: SamplerPresetInputSchema },
  {
    base: { ...DEFAULT_SAMPLING_PARAMETERS, id: 'ночной', name: 'Ночной' },
    name: 'the preset summary',
    schema: SamplerPresetSummarySchema,
  },
  { base: NO_OVERRIDES, name: 'the overrides', schema: SamplingOverridesSchema },
] as const;

describe('sampling parameter bounds', () => {
  it('pins a range for every parameter but the trim strategy', () => {
    expect(['contextTrimStrategy', ...BOUNDS.map(({ key }) => key)].sort()).toEqual(
      Object.keys(SamplingParameterSchemas).sort(),
    );
  });

  describe.each(SCHEMAS)('in $name', ({ base, schema }) => {
    it.each(BOUNDS)('$key runs from $minimum to $maximum', ({ key, maximum, minimum, step }) => {
      const accepts = (value: unknown) => schema.safeParse({ ...base, [key]: value }).success;

      expect([minimum, maximum].map(accepts)).toEqual([true, true]);
      expect([minimum - step, maximum + step, Number.NaN, String(maximum)].map(accepts)).toEqual([
        false,
        false,
        false,
        false,
      ]);
    });

    it.each(BOUNDS.filter(({ step }) => step === 1))('$key takes whole numbers only', ({ key }) => {
      expect(schema.safeParse({ ...base, [key]: 1.5 }).success).toBe(false);
    });
  });
});

describe('derived sampling schemas', () => {
  it('only the overrides take null, for every parameter', () => {
    expect(SamplingOverridesSchema.safeParse(NO_OVERRIDES).success).toBe(true);
    for (const key of Object.keys(NO_OVERRIDES)) {
      expect({
        key,
        accepted: SamplingParametersSchema.safeParse({ ...DEFAULT_SAMPLING_PARAMETERS, [key]: null }).success,
      }).toEqual({ key, accepted: false });
    }
  });

  it('the override flags name every parameter', () => {
    const flags = Object.fromEntries(Object.keys(SamplingParameterSchemas).map((key) => [key, false]));
    const { topP: _topP, ...incomplete } = flags;

    expect(SamplingOverrideFlagsSchema.safeParse(flags).success).toBe(true);
    expect(SamplingOverrideFlagsSchema.safeParse(incomplete).success).toBe(false);
  });

  it('the provider parameters leave out the reply limit and the context fields', () => {
    expect(Object.keys(ProviderSamplingParametersSchema.shape).sort()).toEqual([
      'minP',
      'presencePenalty',
      'repeatPenalty',
      'repeatPenaltyRange',
      'temperature',
      'topK',
      'topP',
    ]);
  });
});
