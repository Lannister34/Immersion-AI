import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import type { GenerationSettingsDraft } from './generation-settings-draft';
import { rebaseGenerationSettingsEdit, restartGenerationSettingsEdit } from './generation-settings-edit';
import { INHERITED_SAMPLER_PRESET } from './sampler-preset-choice';
import { createEmptySamplingDraft } from './sampling-overrides';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '0123456789abcdef',
  baselineText: 'Ты ведущий.',
  promptId: 'Ведущий.json',
};

const BASE: GenerationSettingsDraft = {
  additionalInstructions: 'Кратко.',
  preset: { kind: 'pinned', presetId: 'preset-1' },
  prompt: { kind: 'library', origin: ORIGIN, text: ORIGIN.baselineText },
  sampling: { ...createEmptySamplingDraft(), temperature: '0.8', topP: '0.9' },
};

const CURRENT: GenerationSettingsDraft = {
  additionalInstructions: 'Подробно.',
  preset: { kind: 'pinned', presetId: 'preset-2' },
  prompt: { kind: 'library', origin: { ...ORIGIN, promptId: 'Другой.json' }, text: 'Другой промпт.' },
  sampling: { ...createEmptySamplingDraft(), temperature: '1.2', topK: '40' },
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
    ['the return to the inherited preset', { preset: INHERITED_SAMPLER_PRESET }],
    ['a text of the system prompt', { prompt: { kind: 'library', origin: ORIGIN, text: 'Ты ведущий. {{#if user}}' } }],
    ['an emptied hand-written prompt', { prompt: { kind: 'manual', text: '' } }],
  ])('keeps %s the user edited and nothing else', (_, changes) => {
    expect(rebase(changes)).toEqual({ ...CURRENT, ...changes });
  });

  it('takes a preset pinned elsewhere when the choice here is only an equal copy of the old one', () => {
    expect(rebase({ preset: { kind: 'pinned', presetId: 'preset-1' } }).preset).toEqual(CURRENT.preset);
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

describe('restartGenerationSettingsEdit', () => {
  it('drops the draft for the saved settings', () => {
    const edit = { base: BASE, draft: { ...BASE, additionalInstructions: 'Моё.' } };

    expect(restartGenerationSettingsEdit(edit, CURRENT)).toEqual({ base: CURRENT, draft: CURRENT });
  });

  it('keeps an emptied hand-written prompt that still waits for text', () => {
    const emptied = { kind: 'manual', text: ' ' } as const;
    const edit = { base: BASE, draft: { ...BASE, prompt: emptied } };

    expect(restartGenerationSettingsEdit(edit, CURRENT).draft).toEqual({ ...CURRENT, prompt: emptied });
  });

  it('gives way to a new prompt when the chat file itself held an empty one', () => {
    const stored: GenerationSettingsDraft = { ...BASE, prompt: { kind: 'manual', text: '' } };

    expect(restartGenerationSettingsEdit({ base: stored, draft: stored }, CURRENT).draft).toEqual(CURRENT);
  });
});
