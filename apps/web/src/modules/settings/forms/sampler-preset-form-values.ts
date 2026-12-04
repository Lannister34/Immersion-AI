import { type ReplyTokenLimit, UNLIMITED_REPLY_TOKENS } from '@immersion/contracts/common';
import { DEFAULT_SAMPLING_PARAMETERS, type SamplerPresetInput } from '@immersion/contracts/settings';

import { DEFAULT_REPLY_TOKEN_LIMIT } from '../view-models/default-reply-token-limit';
import type { ReplyLimitFormValue, SamplerPresetFormValues } from './sampler-preset-form';

function toReplyLimitFormValue(limit: ReplyTokenLimit): ReplyLimitFormValue {
  if (limit === UNLIMITED_REPLY_TOKENS) {
    return { limit: String(DEFAULT_REPLY_TOKEN_LIMIT), unlimited: true };
  }
  return { limit: String(limit), unlimited: false };
}

export function toSamplerPresetFormValues(preset: SamplerPresetInput): SamplerPresetFormValues {
  return {
    contextTrimStrategy: preset.contextTrimStrategy,
    maxContextLength: String(preset.maxContextLength),
    maxTokens: toReplyLimitFormValue(preset.maxTokens),
    minP: String(preset.minP),
    name: preset.name,
    presencePenalty: String(preset.presencePenalty),
    repeatPenalty: String(preset.repeatPenalty),
    repeatPenaltyRange: String(preset.repeatPenaltyRange),
    temperature: String(preset.temperature),
    topK: String(preset.topK),
    topP: String(preset.topP),
  };
}

export function defaultSamplerPresetFormValues(name: string): SamplerPresetFormValues {
  return toSamplerPresetFormValues({ ...DEFAULT_SAMPLING_PARAMETERS, name });
}
