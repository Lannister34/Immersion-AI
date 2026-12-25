import type { SamplingParameterKey } from '@immersion/contracts/settings';

export const STORED_SAMPLING_KEYS = {
  contextTrimStrategy: 'context_trim_strategy',
  maxContextLength: 'max_context_length',
  maxTokens: 'max_length',
  minP: 'min_p',
  presencePenalty: 'presence_penalty',
  repeatPenalty: 'rep_pen',
  repeatPenaltyRange: 'rep_pen_range',
  temperature: 'temperature',
  topK: 'top_k',
  topP: 'top_p',
} as const satisfies Record<SamplingParameterKey, string>;
