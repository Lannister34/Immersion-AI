import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';

import type { GenerationSettingsDraft } from './generation-settings-draft';
import { pinnedSamplerPresetId } from './sampler-preset-choice';

export function isContextDraftSaved(draft: GenerationSettingsDraft, saved: ChatGenerationSettingsDto): boolean {
  const savedContext = saved.sampling.maxContextLength === null ? '' : String(saved.sampling.maxContextLength);

  return (
    draft.sampling.maxContextLength.trim() === savedContext &&
    pinnedSamplerPresetId(draft.preset) === saved.samplerPresetId
  );
}
