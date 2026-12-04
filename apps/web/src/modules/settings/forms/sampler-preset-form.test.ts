import { DEFAULT_SAMPLING_PARAMETERS, type SamplerPresetInput } from '@immersion/contracts/settings';
import type { FieldErrors, ResolverOptions } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { zodFormResolver } from '../../../shared/forms/zod-form-resolver';
import { type SamplerPresetFormValues, samplerPresetFormSchema } from './sampler-preset-form';
import { defaultSamplerPresetFormValues, toSamplerPresetFormValues } from './sampler-preset-form-values';

const TUNED_PRESET: SamplerPresetInput = {
  contextTrimStrategy: 'trim_start',
  maxContextLength: 16_384,
  maxTokens: 900,
  minP: 0.1,
  name: 'Мой пресет',
  presencePenalty: -0.4,
  repeatPenalty: 1.2,
  repeatPenaltyRange: 512,
  temperature: 0.6,
  topK: 40,
  topP: 0.9,
};

const OPTIONS: ResolverOptions<SamplerPresetFormValues> = { fields: {}, shouldUseNativeValidation: false };

function formOf(overrides: Partial<SamplerPresetFormValues>): SamplerPresetFormValues {
  return { ...toSamplerPresetFormValues(TUNED_PRESET), ...overrides };
}

async function errorsOf(values: SamplerPresetFormValues): Promise<FieldErrors<SamplerPresetFormValues>> {
  const result = await zodFormResolver(samplerPresetFormSchema)(values, undefined, OPTIONS);
  return result.errors;
}

describe('samplerPresetFormSchema', () => {
  it('accepts 600 tokens, 0.72 temperature and a 12000 context', () => {
    const values = formOf({
      maxContextLength: '12000',
      maxTokens: { limit: '600', unlimited: false },
      temperature: '0.72',
    });

    expect(samplerPresetFormSchema.parse(values)).toEqual({
      ...TUNED_PRESET,
      maxContextLength: 12_000,
      maxTokens: 600,
      temperature: 0.72,
    });
  });

  it('accepts a comma decimal', () => {
    expect(samplerPresetFormSchema.parse(formOf({ minP: '0,05', temperature: ' 0,73 ' }))).toMatchObject({
      minP: 0.05,
      temperature: 0.73,
    });
  });

  it('rejects top P 1.5 on its field', async () => {
    const errors = await errorsOf(formOf({ topP: '1.5' }));

    expect(Object.keys(errors)).toEqual(['topP']);
    expect(errors.topP?.message).toBe('Не больше 1');
  });

  it('an emptied field is an error, not zero', async () => {
    const values = formOf({ temperature: '' });

    expect(samplerPresetFormSchema.safeParse(values).success).toBe(false);
    expect((await errorsOf(values)).temperature?.message).toBe('Заполните поле');
  });

  it('a cleared reply limit is an error on the limit field, next to the errors of other fields', async () => {
    const errors = await errorsOf(formOf({ maxTokens: { limit: '', unlimited: false }, topK: '1.5' }));

    expect(errors.maxTokens?.limit?.message).toBe('Заполните поле');
    expect(errors.topK?.message).toBe('Нужно целое число');
  });

  it('an unlimited reply ignores the limit text', () => {
    const values = formOf({ maxTokens: { limit: '', unlimited: true } });

    expect(samplerPresetFormSchema.parse(values).maxTokens).toBe('unlimited');
  });

  it('a preset round-trips through form values', () => {
    expect(samplerPresetFormSchema.parse(toSamplerPresetFormValues(TUNED_PRESET))).toEqual(TUNED_PRESET);

    const unlimited = { ...TUNED_PRESET, maxTokens: 'unlimited' as const };
    expect(samplerPresetFormSchema.parse(toSamplerPresetFormValues(unlimited))).toEqual(unlimited);
  });

  it('a value String writes in exponent form round-trips', () => {
    const tiny = { ...TUNED_PRESET, minP: 1e-7, repeatPenaltyRange: 10_000_000 };

    expect(samplerPresetFormSchema.parse(toSamplerPresetFormValues(tiny))).toEqual(tiny);
  });
});

describe('defaultSamplerPresetFormValues', () => {
  it('fills every sampler value from the contract defaults and keeps the given name', () => {
    expect(samplerPresetFormSchema.parse(defaultSamplerPresetFormValues('Мой пресет'))).toEqual({
      ...DEFAULT_SAMPLING_PARAMETERS,
      name: 'Мой пресет',
    });
  });
});
