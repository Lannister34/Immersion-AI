import type { SamplerPresetSummary } from '@immersion/contracts/settings';

export function samplerPresetFixture(overrides: Partial<SamplerPresetSummary> = {}): SamplerPresetSummary {
  return {
    contextTrimStrategy: 'trim_middle',
    id: 'default',
    maxContextLength: 8192,
    maxTokens: 600,
    minP: 0,
    name: 'Default',
    presencePenalty: 0,
    repeatPenalty: 1,
    repeatPenaltyRange: 0,
    temperature: 1,
    topK: 0,
    topP: 1,
    ...overrides,
  };
}
