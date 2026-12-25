import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import type { GenerationSettingsDraft } from './generation-settings-draft';
import { rebaseGenerationSettingsEdit } from './generation-settings-edit';
import { createEmptySamplingDraft } from './sampling-overrides';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '0123456789abcdef',
  baselineText: 'Ты ведущий.',
  promptId: 'Ведущий.json',
};

const BASE: GenerationSettingsDraft = {
  additionalInstructions: 'Кратко.',
  samplerPresetId: 'preset-1',
  sampling: { ...createEmptySamplingDraft(), temperature: '0.8', topP: '0.9' },
  systemPrompt: ORIGIN.baselineText,
  systemPromptOrigin: ORIGIN,
};

const CURRENT: GenerationSettingsDraft = {
  additionalInstructions: 'Подробно.',
  samplerPresetId: 'preset-2',
  sampling: { ...createEmptySamplingDraft(), temperature: '1.2', topK: '40' },
  systemPrompt: 'Другой промпт.',
  systemPromptOrigin: { ...ORIGIN, promptId: 'Другой.json' },
};

function rebase(changes: Partial<GenerationSettingsDraft>): GenerationSettingsDraft {
  return rebaseGenerationSettingsEdit({ base: BASE, draft: { ...BASE, ...changes } }, CURRENT).draft;
}

describe('rebaseGenerationSettingsEdit', () => {
  it('takes every current value when nothing was edited', () => {
    expect(rebase({})).toEqual(CURRENT);
  });

  it.each<[string, Partial<GenerationSettingsDraft>]>([
    ['additional instructions', { additionalInstructions: '' }],
    ['a preset', { samplerPresetId: '' }],
    ['a text of the system prompt', { systemPrompt: 'Ты ведущий. {{#if user}}' }],
  ])('keeps %s the user edited and nothing else', (_, changes) => {
    const kept = 'systemPrompt' in changes ? { ...changes, systemPromptOrigin: ORIGIN } : changes;

    expect(rebase(changes)).toEqual({ ...CURRENT, ...kept });
  });

  it('decides each sampling value on its own, a cleared one included', () => {
    const { sampling } = rebase({ sampling: { ...BASE.sampling, minP: '0,05', temperature: '', topP: ' 0.9 ' } });

    expect(sampling).toEqual({ ...CURRENT.sampling, minP: '0,05', temperature: '' });
  });

  it('measures the next change from the settings it was laid over', () => {
    const edit = { base: BASE, draft: { ...BASE, additionalInstructions: 'Моё.' } };
    const once = rebaseGenerationSettingsEdit(edit, CURRENT);
    const twice = rebaseGenerationSettingsEdit(once, BASE);

    expect(twice.draft).toEqual({ ...BASE, additionalInstructions: 'Моё.' });
  });
});
