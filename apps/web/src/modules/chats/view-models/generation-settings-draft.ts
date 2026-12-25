import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';

import { type SamplingOverridesDraft, samplingDraftsEqual, toSamplingDraft } from './sampling-overrides';
import { systemPromptDraftsEqual } from './system-prompt-link';

export const INHERIT_PRESET_VALUE = '';

export interface GenerationSettingsDraft {
  additionalInstructions: string;
  samplerPresetId: string;
  sampling: SamplingOverridesDraft;
  systemPrompt: string;
  systemPromptOrigin: ChatSystemPromptOriginDto | null;
}

export function toGenerationSettingsDraft(generationSettings: ChatGenerationSettingsDto): GenerationSettingsDraft {
  return {
    additionalInstructions: generationSettings.additionalInstructions ?? '',
    samplerPresetId: generationSettings.samplerPresetId ?? INHERIT_PRESET_VALUE,
    sampling: toSamplingDraft(generationSettings.sampling),
    systemPrompt: generationSettings.systemPrompt ?? '',
    systemPromptOrigin: generationSettings.systemPromptOrigin,
  };
}

export function generationSettingsDraftsEqual(left: GenerationSettingsDraft, right: GenerationSettingsDraft): boolean {
  return (
    left.additionalInstructions === right.additionalInstructions &&
    left.samplerPresetId === right.samplerPresetId &&
    systemPromptDraftsEqual(left, right) &&
    samplingDraftsEqual(left.sampling, right.sampling)
  );
}
