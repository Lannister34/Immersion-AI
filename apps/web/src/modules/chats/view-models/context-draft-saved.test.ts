import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { isContextDraftSaved } from './context-draft-saved';
import { toGenerationSettingsDraft } from './generation-settings-draft';

const SAVED: ChatGenerationSettingsDto = {
  additionalInstructions: null,
  samplerPresetId: null,
  sampling: {
    contextTrimStrategy: null,
    maxContextLength: 48_000,
    maxTokens: null,
    minP: null,
    presencePenalty: null,
    repeatPenalty: null,
    repeatPenaltyRange: null,
    temperature: null,
    topK: null,
    topP: null,
  },
  systemPrompt: null,
  systemPromptOrigin: null,
};

describe('isContextDraftSaved', () => {
  it('holds while the edited context and preset are the saved ones', () => {
    expect(isContextDraftSaved(toGenerationSettingsDraft(SAVED), SAVED)).toBe(true);
  });

  it('fails while an edited context, a cleared override or another preset is not saved yet', () => {
    const draft = toGenerationSettingsDraft(SAVED);

    expect(isContextDraftSaved({ ...draft, sampling: { ...draft.sampling, maxContextLength: '64000' } }, SAVED)).toBe(
      false,
    );
    expect(isContextDraftSaved({ ...draft, sampling: { ...draft.sampling, maxContextLength: '' } }, SAVED)).toBe(false);
    expect(isContextDraftSaved({ ...draft, preset: { kind: 'pinned', presetId: 'artemis' } }, SAVED)).toBe(false);
  });
});
