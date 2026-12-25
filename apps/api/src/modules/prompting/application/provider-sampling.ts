import type { ProviderSamplingParameters } from '@immersion/contracts/settings';

export function toProviderSampling(sampling: ProviderSamplingParameters): ProviderSamplingParameters {
  return {
    minP: sampling.minP,
    presencePenalty: sampling.presencePenalty,
    repeatPenalty: sampling.repeatPenalty,
    repeatPenaltyRange: sampling.repeatPenaltyRange,
    temperature: sampling.temperature,
    topK: sampling.topK,
    topP: sampling.topP,
  };
}
