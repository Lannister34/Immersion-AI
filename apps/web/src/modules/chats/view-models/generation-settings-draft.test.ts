import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import {
  type GenerationSettingsDraft,
  generationSettingsDraftsEqual,
  toGenerationSettingsCommand,
  toGenerationSettingsDraft,
} from './generation-settings-draft';
import { INHERITED_SAMPLER_PRESET } from './sampler-preset-choice';
import { CONSTRUCTOR_SYSTEM_PROMPT } from './system-prompt-choice';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '0123456789abcdef',
  baselineText: 'Ты ведущий.',
  promptId: 'Ведущий.json',
};
const SAVED: ChatGenerationSettingsDto = {
  ...buildChatSession('chat-1', []).generationSettings,
  additionalInstructions: 'Кратко.',
  samplerPresetId: 'долгий разговор',
  systemPrompt: 'Ты капитан шхуны.',
};

function commandOf(changes: Partial<GenerationSettingsDraft>, saved = SAVED): ChatGenerationSettingsDto {
  const base = toGenerationSettingsDraft(saved);
  return toGenerationSettingsCommand({
    draft: { ...base, ...changes },
    sampling: saved.sampling,
    savedPrompt: base.prompt,
  });
}

describe('toGenerationSettingsCommand', () => {
  it.each<[string, Partial<ChatGenerationSettingsDto>]>([
    ['a pinned preset and a hand-written prompt', {}],
    ['the inherited preset and the constructor', { samplerPresetId: null, systemPrompt: null }],
    ['an emptied library copy', { systemPrompt: '', systemPromptOrigin: ORIGIN }],
  ])('sends %s back as it was read', (_label, settings) => {
    const saved = { ...SAVED, ...settings };

    expect(commandOf({}, saved)).toEqual(saved);
  });

  it('an emptied manual prompt keeps the saved prompt while the other edits are saved', () => {
    const emptied = { additionalInstructions: 'Подробно.', prompt: { kind: 'manual', text: ' ' } } as const;

    expect(commandOf(emptied)).toEqual({ ...SAVED, additionalInstructions: 'Подробно.' });
  });

  it('an emptied manual prompt keeps the origin of a saved library copy too', () => {
    const saved = { ...SAVED, systemPrompt: 'Правка', systemPromptOrigin: ORIGIN };

    expect(commandOf({ prompt: { kind: 'manual', text: '' } }, saved)).toEqual(saved);
  });

  it('rebuilding the prompt and returning to the inherited preset send null', () => {
    expect(commandOf({ preset: INHERITED_SAMPLER_PRESET, prompt: CONSTRUCTOR_SYSTEM_PROMPT })).toEqual({
      ...SAVED,
      samplerPresetId: null,
      systemPrompt: null,
    });
  });
});

describe('generationSettingsDraftsEqual', () => {
  it('compares choices by value', () => {
    expect(generationSettingsDraftsEqual(toGenerationSettingsDraft(SAVED), toGenerationSettingsDraft(SAVED))).toBe(
      true,
    );
    expect(
      generationSettingsDraftsEqual(
        toGenerationSettingsDraft(SAVED),
        toGenerationSettingsDraft({ ...SAVED, samplerPresetId: null }),
      ),
    ).toBe(false);
  });
});
