import { ChatGenerationSettingsDtoSchema } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import {
  type ChatGenerationSettingsRecord,
  createDefaultChatGenerationSettings,
  createDefaultChatSamplingOverrides,
} from '../domain/chat-records.js';
import {
  decodeStoredChatGenerationSettings,
  encodeStoredChatGenerationSettings,
} from './stored-chat-generation-settings.js';

const OVER_LIMIT_PROMPT = 'Ж'.repeat(20_001);

const STORED_ORIGIN = {
  baseline_revision: '0123456789abcdef',
  baseline_text: 'Ты — рассказчик.',
  prompt_id: 'narrator',
};

const FULL_SETTINGS: ChatGenerationSettingsRecord = {
  additionalInstructions: 'Пиши кратко.',
  samplerPresetId: 'пресет-1',
  sampling: {
    contextTrimStrategy: 'trim_start',
    maxContextLength: 4096,
    maxTokens: 321,
    minP: 0.05,
    presencePenalty: -0.25,
    repeatPenalty: 1.12,
    repeatPenaltyRange: 256,
    temperature: 0.33,
    topK: 12,
    topP: 0.77,
  },
  systemPrompt: 'Ты — рассказчик.',
  systemPromptOrigin: { baselineRevision: '0123456789abcdef', baselineText: 'Ты — рассказчик.', promptId: 'narrator' },
};

describe('decodeStoredChatGenerationSettings', () => {
  it('reads an empty sampler_preset_id as inherit', () => {
    const decoded = decodeStoredChatGenerationSettings({ sampler_preset_id: '', system_prompt: 'Привет.' });

    expect(decoded.settings).toMatchObject({ samplerPresetId: null, systemPrompt: 'Привет.' });
    expect(decoded.degradedKeys).toEqual(['generation_settings.sampler_preset_id']);
  });

  it('reads a zero max_context_length as an override, not as inherit', () => {
    const decoded = decodeStoredChatGenerationSettings({ sampling: { max_context_length: 0 } });

    expect(decoded.settings.sampling).toEqual({ ...createDefaultChatSamplingOverrides(), maxContextLength: 0 });
    expect(decoded.degradedKeys).toEqual([]);
  });

  it('reads an override above the preset limits as inherit and keeps the others', () => {
    const decoded = decodeStoredChatGenerationSettings({
      sampling: { presence_penalty: 7, temperature: 0.7, top_p: 5 },
    });

    expect(decoded.settings.sampling).toEqual({ ...createDefaultChatSamplingOverrides(), temperature: 0.7 });
    expect([...decoded.degradedKeys].sort()).toEqual([
      'generation_settings.sampling.presence_penalty',
      'generation_settings.sampling.top_p',
    ]);
  });

  it.each([
    ['a string', 'настройки'],
    ['an array', [{ system_prompt: 'Привет.' }]],
    ['a number', 42],
    ['a boolean', true],
  ])('reads a non-object generation_settings as the defaults: %s', (_name, stored) => {
    expect(decodeStoredChatGenerationSettings(stored)).toEqual({
      settings: createDefaultChatGenerationSettings(),
      degradedKeys: ['generation_settings'],
    });
  });

  it.each([
    null,
    undefined,
  ])('reads an absent generation_settings (%s) as the defaults without reporting it', (stored) => {
    expect(decodeStoredChatGenerationSettings(stored)).toEqual({
      settings: createDefaultChatGenerationSettings(),
      degradedKeys: [],
    });
  });

  it('reads a non-object sampling as inherit for every override and keeps the other fields', () => {
    const decoded = decodeStoredChatGenerationSettings({ sampling: [0.7], system_prompt: 'Привет.' });

    expect(decoded.settings).toMatchObject({
      sampling: createDefaultChatSamplingOverrides(),
      systemPrompt: 'Привет.',
    });
    expect(decoded.degradedKeys).toEqual(['generation_settings.sampling']);
  });

  it('keeps a system prompt longer than the edit limit', () => {
    const decoded = decodeStoredChatGenerationSettings({
      additional_instructions: OVER_LIMIT_PROMPT,
      system_prompt: OVER_LIMIT_PROMPT,
    });

    expect(decoded.settings.systemPrompt).toBe(OVER_LIMIT_PROMPT);
    expect(decoded.settings.additionalInstructions).toBe(OVER_LIMIT_PROMPT);
    expect(decoded.degradedKeys).toEqual([]);
  });

  it('reports each degraded key by its stored path and nothing for absent or null keys', () => {
    const decoded = decodeStoredChatGenerationSettings({
      additional_instructions: 17,
      sampler_preset_id: null,
      sampling: {
        context_trim_strategy: 'trim_end',
        max_length: 0,
        min_p: -1,
        presence_penalty: null,
        rep_pen: '1.1',
        rep_pen_range: 1.5,
        top_k: -3,
        top_p: { value: 0.9 },
      },
      system_prompt: ['Привет.'],
    });

    expect(decoded.settings).toEqual(createDefaultChatGenerationSettings());
    expect([...decoded.degradedKeys].sort()).toEqual(
      [
        'generation_settings.additional_instructions',
        'generation_settings.sampling.context_trim_strategy',
        'generation_settings.sampling.max_length',
        'generation_settings.sampling.min_p',
        'generation_settings.sampling.rep_pen',
        'generation_settings.sampling.rep_pen_range',
        'generation_settings.sampling.top_k',
        'generation_settings.sampling.top_p',
        'generation_settings.system_prompt',
      ].sort(),
    );
  });

  it('decodes hostile stored values into settings the response contract accepts', () => {
    const decoded = decodeStoredChatGenerationSettings({
      additional_instructions: OVER_LIMIT_PROMPT,
      sampler_preset_id: '',
      sampling: {
        context_trim_strategy: 'TRIM_START',
        max_context_length: -1,
        max_length: 10_000_001,
        min_p: Number.MAX_VALUE,
        presence_penalty: 'высокий',
        rep_pen: -0.1,
        rep_pen_range: -1,
        temperature: -0.5,
        top_k: 0.5,
        top_p: -0.01,
      },
      system_prompt: OVER_LIMIT_PROMPT,
      system_prompt_origin: { prompt_id: '../escape.json' },
    });

    expect(ChatGenerationSettingsDtoSchema.safeParse(decoded.settings).success).toBe(true);
  });

  it('reads the unlimited reply limit as stored', () => {
    expect(
      decodeStoredChatGenerationSettings({ sampling: { max_length: 'unlimited' } }).settings.sampling.maxTokens,
    ).toBe('unlimited');
  });

  it('drops the origin of a chat without a system prompt without reporting it', () => {
    const decoded = decodeStoredChatGenerationSettings({ system_prompt: null, system_prompt_origin: STORED_ORIGIN });

    expect(decoded.settings.systemPromptOrigin).toBeNull();
    expect(decoded.degradedKeys).toEqual([]);
  });

  it('reads a malformed origin of a kept system prompt as none and reports it', () => {
    const decoded = decodeStoredChatGenerationSettings({
      system_prompt: 'Ты — рассказчик.',
      system_prompt_origin: { prompt_id: '../escape.json' },
    });

    expect(decoded.settings).toMatchObject({ systemPrompt: 'Ты — рассказчик.', systemPromptOrigin: null });
    expect(decoded.degradedKeys).toEqual(['generation_settings.system_prompt_origin']);
  });
});

describe('encodeStoredChatGenerationSettings', () => {
  it('round-trips every field through encode and decode', () => {
    const encoded = encodeStoredChatGenerationSettings(FULL_SETTINGS);

    expect(encoded).toEqual({
      additional_instructions: 'Пиши кратко.',
      sampler_preset_id: 'пресет-1',
      sampling: {
        context_trim_strategy: 'trim_start',
        max_context_length: 4096,
        max_length: 321,
        min_p: 0.05,
        presence_penalty: -0.25,
        rep_pen: 1.12,
        rep_pen_range: 256,
        temperature: 0.33,
        top_k: 12,
        top_p: 0.77,
      },
      system_prompt: 'Ты — рассказчик.',
      system_prompt_origin: STORED_ORIGIN,
    });
    expect(decodeStoredChatGenerationSettings(JSON.parse(JSON.stringify(encoded)))).toEqual({
      settings: FULL_SETTINGS,
      degradedKeys: [],
    });
  });

  it('round-trips the unlimited reply limit and the defaults', () => {
    const unlimited = {
      ...createDefaultChatGenerationSettings(),
      sampling: { ...createDefaultChatSamplingOverrides(), maxTokens: 'unlimited' as const },
    };

    for (const settings of [unlimited, createDefaultChatGenerationSettings()]) {
      expect(decodeStoredChatGenerationSettings(encodeStoredChatGenerationSettings(settings)).settings).toEqual(
        settings,
      );
    }
  });

  it('keeps unknown keys of generation_settings and sampling when encoding', () => {
    const stored = {
      future_flag: { включено: true },
      sampler_preset_id: '',
      sampling: { mirostat: 2, temperature: 0.7, top_k: 'много', top_p: 5 },
      system_prompt: OVER_LIMIT_PROMPT,
    };
    const { settings } = decodeStoredChatGenerationSettings(stored);

    const encoded = encodeStoredChatGenerationSettings(settings, stored);

    expect(encoded).toMatchObject({
      future_flag: { включено: true },
      sampler_preset_id: null,
      sampling: { mirostat: 2, temperature: 0.7, top_k: null, top_p: null },
      system_prompt: OVER_LIMIT_PROMPT,
    });
  });

  it('writes fresh settings over a stored value that is not an object', () => {
    for (const stored of ['настройки', [1, 2], 42, null]) {
      expect(encodeStoredChatGenerationSettings(FULL_SETTINGS, stored)).toEqual(
        encodeStoredChatGenerationSettings(FULL_SETTINGS),
      );
    }
    expect(encodeStoredChatGenerationSettings(FULL_SETTINGS, { sampling: [1], extra: 'да' })).toEqual({
      ...encodeStoredChatGenerationSettings(FULL_SETTINGS),
      extra: 'да',
    });
  });
});
