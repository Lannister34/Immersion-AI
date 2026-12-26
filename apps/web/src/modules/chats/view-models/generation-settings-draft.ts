import type { ChatGenerationSettingsDto, ChatSamplingOverridesDto } from '@immersion/contracts/chats';

import {
  pinnedSamplerPresetId,
  type SamplerPresetChoice,
  samplerPresetChoicesEqual,
  toSamplerPresetChoice,
} from './sampler-preset-choice';
import { type SamplingOverridesDraft, samplingDraftsEqual, toSamplingDraft } from './sampling-overrides';
import {
  type SystemPromptChoice,
  systemPromptChoicesEqual,
  systemPromptInEffect,
  toStoredSystemPrompt,
  toSystemPromptChoice,
} from './system-prompt-choice';

export interface GenerationSettingsDraft {
  additionalInstructions: string;
  preset: SamplerPresetChoice;
  prompt: SystemPromptChoice;
  sampling: SamplingOverridesDraft;
}

export interface GenerationSettingsToSave {
  readonly draft: GenerationSettingsDraft;
  readonly sampling: ChatSamplingOverridesDto;
  readonly savedPrompt: SystemPromptChoice;
}

export function toGenerationSettingsDraft(generationSettings: ChatGenerationSettingsDto): GenerationSettingsDraft {
  return {
    additionalInstructions: generationSettings.additionalInstructions ?? '',
    preset: toSamplerPresetChoice(generationSettings.samplerPresetId),
    prompt: toSystemPromptChoice(generationSettings),
    sampling: toSamplingDraft(generationSettings.sampling),
  };
}

export function toGenerationSettingsCommand({
  draft,
  sampling,
  savedPrompt,
}: GenerationSettingsToSave): ChatGenerationSettingsDto {
  return {
    additionalInstructions: draft.additionalInstructions.trim().length > 0 ? draft.additionalInstructions : null,
    samplerPresetId: pinnedSamplerPresetId(draft.preset),
    sampling,
    ...toStoredSystemPrompt(systemPromptInEffect(draft.prompt, savedPrompt)),
  };
}

export function generationSettingsDraftsEqual(left: GenerationSettingsDraft, right: GenerationSettingsDraft): boolean {
  return (
    left.additionalInstructions === right.additionalInstructions &&
    samplerPresetChoicesEqual(left.preset, right.preset) &&
    systemPromptChoicesEqual(left.prompt, right.prompt) &&
    samplingDraftsEqual(left.sampling, right.sampling)
  );
}
