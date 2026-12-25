import {
  type SamplingOverrideFlags,
  SamplingOverrideFlagsSchema,
  type SamplingOverrides,
  SamplingParameterKeySchema,
  type SamplingParameters,
} from '@immersion/contracts/settings';

export interface MergedSampling {
  readonly appliedOverrides: SamplingOverrideFlags;
  readonly sampling: SamplingParameters;
}

export function mergeSamplingOverrides(preset: SamplingParameters, overrides: SamplingOverrides): MergedSampling {
  return {
    appliedOverrides: SamplingOverrideFlagsSchema.parse(
      Object.fromEntries(SamplingParameterKeySchema.options.map((key) => [key, overrides[key] !== null])),
    ),
    sampling: {
      contextTrimStrategy: overrides.contextTrimStrategy ?? preset.contextTrimStrategy,
      maxContextLength: overrides.maxContextLength ?? preset.maxContextLength,
      maxTokens: overrides.maxTokens ?? preset.maxTokens,
      minP: overrides.minP ?? preset.minP,
      presencePenalty: overrides.presencePenalty ?? preset.presencePenalty,
      repeatPenalty: overrides.repeatPenalty ?? preset.repeatPenalty,
      repeatPenaltyRange: overrides.repeatPenaltyRange ?? preset.repeatPenaltyRange,
      temperature: overrides.temperature ?? preset.temperature,
      topK: overrides.topK ?? preset.topK,
      topP: overrides.topP ?? preset.topP,
    },
  };
}
