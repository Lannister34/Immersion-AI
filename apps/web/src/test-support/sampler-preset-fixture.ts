import type { SamplerPresetSummary } from '@immersion/contracts/settings';

export function buildSamplerPreset(
  overrides: Partial<SamplerPresetSummary> & Pick<SamplerPresetSummary, 'id' | 'name'>,
): SamplerPresetSummary {
  return {
    contextTrimStrategy: 'trim_middle',
    maxContextLength: 8192,
    maxTokens: 512,
    minP: 0.05,
    presencePenalty: 0,
    repeatPenalty: 1.1,
    repeatPenaltyRange: 2048,
    temperature: 0.8,
    topK: 40,
    topP: 0.95,
    ...overrides,
  };
}
