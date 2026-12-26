import type { GenerationSettingsDraft } from './generation-settings-draft';
import { samplerPresetChoicesEqual } from './sampler-preset-choice';
import { SAMPLING_OVERRIDE_KEYS, type SamplingOverridesDraft } from './sampling-overrides';
import { isEmptiedManualPrompt, systemPromptChoicesEqual } from './system-prompt-choice';

export interface GenerationSettingsEdit {
  readonly base: GenerationSettingsDraft;
  readonly draft: GenerationSettingsDraft;
}

function rebaseSampling({ base, draft }: GenerationSettingsEdit, current: GenerationSettingsDraft) {
  const sampling: SamplingOverridesDraft = { ...current.sampling };

  for (const key of SAMPLING_OVERRIDE_KEYS) {
    if (draft.sampling[key].trim() !== base.sampling[key].trim()) sampling[key] = draft.sampling[key];
  }

  return sampling;
}

export function rebaseGenerationSettingsEdit(
  edit: GenerationSettingsEdit,
  current: GenerationSettingsDraft,
): GenerationSettingsEdit {
  const { base, draft } = edit;

  return {
    base: current,
    draft: {
      additionalInstructions:
        draft.additionalInstructions === base.additionalInstructions
          ? current.additionalInstructions
          : draft.additionalInstructions,
      preset: samplerPresetChoicesEqual(draft.preset, base.preset) ? current.preset : draft.preset,
      prompt: systemPromptChoicesEqual(draft.prompt, base.prompt) ? current.prompt : draft.prompt,
      sampling: rebaseSampling(edit, current),
    },
  };
}

export function restartGenerationSettingsEdit(
  { base, draft }: GenerationSettingsEdit,
  current: GenerationSettingsDraft,
): GenerationSettingsEdit {
  const waitsForText = isEmptiedManualPrompt(draft.prompt) && !systemPromptChoicesEqual(draft.prompt, base.prompt);

  return { base: current, draft: waitsForText ? { ...current, prompt: draft.prompt } : current };
}
