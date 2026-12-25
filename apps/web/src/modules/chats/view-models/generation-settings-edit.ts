import type { GenerationSettingsDraft } from './generation-settings-draft';
import { SAMPLING_OVERRIDE_KEYS, type SamplingOverridesDraft } from './sampling-overrides';
import { systemPromptDraftsEqual } from './system-prompt-link';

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
  const { systemPrompt, systemPromptOrigin } = systemPromptDraftsEqual(draft, base) ? current : draft;

  return {
    base: current,
    draft: {
      additionalInstructions:
        draft.additionalInstructions === base.additionalInstructions
          ? current.additionalInstructions
          : draft.additionalInstructions,
      samplerPresetId: draft.samplerPresetId === base.samplerPresetId ? current.samplerPresetId : draft.samplerPresetId,
      sampling: rebaseSampling(edit, current),
      systemPrompt,
      systemPromptOrigin,
    },
  };
}
