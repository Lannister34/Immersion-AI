import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ChatListResponseSchema,
  type ChatSamplingOverridesDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
} from '@immersion/contracts/chats';
import { ChatReplyPromptPreviewResponseSchema } from '@immersion/contracts/generation';
import {
  DEFAULT_SAMPLING_PARAMETERS,
  SamplerPresetMutationResponseSchema,
  SettingsOverviewResponseSchema,
} from '@immersion/contracts/settings';
import { beforeEach, describe, expect, it } from 'vitest';

import { readStoredChatFile } from './test-support/stored-chat-file.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { useTestApi } from './test-support/use-test-api.js';

const CHAT_ID = 'old-chat';

const OUT_OF_RANGE_PRESET = storedSamplerPreset('old', 'Старая', {
  mirostat: 2,
  presence_penalty: -7,
  temperature: 987.5,
  top_k: 40,
  top_p: 5,
});

const HEALTHY_PRESET = storedSamplerPreset('healthy', 'Обычная', { top_p: 0.9 });

const STORED_OVERRIDES = { min_p: 3, mirostat: 2, rep_pen: 1.2, temperature: 0.4, top_p: 5 };

const NO_SAMPLING_OVERRIDES: ChatSamplingOverridesDto = {
  contextTrimStrategy: null,
  maxContextLength: null,
  maxTokens: null,
  minP: null,
  presencePenalty: null,
  repeatPenalty: null,
  repeatPenaltyRange: null,
  temperature: null,
  topK: null,
  topP: null,
};

describe('stored sampling values outside the contract limits', () => {
  const api = useTestApi();

  function chatFilePath(): string {
    return path.join(api().dataRoot, 'chats', '_no_character_', `${CHAT_ID}.jsonl`);
  }

  async function writeChat(samplerPresetId: string): Promise<void> {
    const lines = [
      {
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Старый чат',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        character_name: '',
        generation_settings: { sampler_preset_id: samplerPresetId, sampling: STORED_OVERRIDES },
        user_name: 'Тестер',
      },
      { is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:01.000Z' },
    ];

    await fs.mkdir(path.dirname(chatFilePath()), { recursive: true });
    await fs.writeFile(chatFilePath(), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`, 'utf8');
  }

  async function previewPrompt() {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: CHAT_ID },
    });

    expect(response.statusCode).toBe(200);

    return ChatReplyPromptPreviewResponseSchema.parse(response.json());
  }

  beforeEach(async () => {
    await api().settings.write({
      activePresetId: 'old',
      samplerPresets: [OUT_OF_RANGE_PRESET, HEALTHY_PRESET],
      userName: 'Тестер',
    });
    await api().settings.useExternalProvider({ url: 'http://127.0.0.1:6021' });
    await writeChat('healthy');
  });

  it('a stored preset with top_p 5 reads as the default top_p and keeps its other values', async () => {
    const response = await api().app.inject({ method: 'GET', url: '/api/settings/overview' });

    expect(response.statusCode).toBe(200);

    const { sampler } = SettingsOverviewResponseSchema.parse(response.json());

    expect(sampler.activePresetId).toBe('old');
    expect(sampler.presets).toEqual([
      { ...DEFAULT_SAMPLING_PARAMETERS, id: 'old', maxTokens: 600, name: 'Старая', topK: 40 },
      { ...DEFAULT_SAMPLING_PARAMETERS, id: 'healthy', maxTokens: 600, name: 'Обычная', topP: 0.9 },
    ]);
  });

  it('a chat stored with top_p 5 still opens, is listed and inherits the preset topP', async () => {
    const { app } = api();
    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${CHAT_ID}` });
    const listResponse = await app.inject({ method: 'GET', url: '/api/chats' });

    expect(sessionResponse.statusCode).toBe(200);
    expect(GetChatSessionResponseSchema.parse(sessionResponse.json()).generationSettings.sampling).toEqual({
      ...NO_SAMPLING_OVERRIDES,
      repeatPenalty: 1.2,
      temperature: 0.4,
    });
    expect(listResponse.statusCode).toBe(200);
    expect(ChatListResponseSchema.parse(listResponse.json()).items.map(({ id }) => id)).toEqual([CHAT_ID]);

    const preview = await previewPrompt();

    expect(preview.effectiveSettings.appliedChatOverrides).toMatchObject({
      minP: false,
      temperature: true,
      topP: false,
    });
    expect(preview.request.sampling).toMatchObject({ minP: 0.02, repeatPenalty: 1.2, temperature: 0.4, topP: 0.9 });
  });

  it('the prompt preview falls back to the defaults when the preset is out of range too', async () => {
    await writeChat('old');

    const preview = await previewPrompt();

    expect(preview.request.sampling).toMatchObject({
      minP: DEFAULT_SAMPLING_PARAMETERS.minP,
      presencePenalty: DEFAULT_SAMPLING_PARAMETERS.presencePenalty,
      temperature: 0.4,
      topK: 40,
      topP: DEFAULT_SAMPLING_PARAMETERS.topP,
    });
  });

  it('logs the stored path of each ignored value and never the value', async () => {
    const { app, logs } = api();
    await app.inject({ method: 'GET', url: '/api/settings/overview' });
    await app.inject({ method: 'GET', url: `/api/chats/${CHAT_ID}` });

    const warnings = logs.lines.filter((line) => line.level === 'warn');

    expect(warnings.flatMap((line) => line.fields ?? []).sort()).toEqual([
      'samplerPresets.old.presence_penalty',
      'samplerPresets.old.temperature',
      'samplerPresets.old.top_p',
    ]);
    expect(warnings.flatMap((line) => line.key ?? []).sort()).toEqual([
      'generation_settings.sampling.min_p',
      'generation_settings.sampling.top_p',
    ]);
    expect(JSON.stringify(warnings)).not.toContain('987.5');
  });

  it('renaming the chat clears only its out-of-range overrides', async () => {
    const response = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${CHAT_ID}/title`,
      payload: { title: 'Новое имя' },
    });

    expect(response.statusCode).toBe(200);

    const { header } = await readStoredChatFile(chatFilePath());

    expect(header.generation_settings).toMatchObject({
      sampler_preset_id: 'healthy',
      sampling: { min_p: null, mirostat: 2, rep_pen: 1.2, temperature: 0.4, top_p: null },
    });
  });

  it('saving another preset, a binding or the active preset leaves the out-of-range preset as stored', async () => {
    const { app, settings } = api();
    const responses = [
      await app.inject({
        method: 'PUT',
        url: '/api/settings/sampler/presets/healthy',
        payload: { ...DEFAULT_SAMPLING_PARAMETERS, name: 'Обычная', topP: 0.5 },
      }),
      await app.inject({
        method: 'PUT',
        url: `/api/settings/sampler/bindings/${encodeURIComponent('Квен.gguf')}`,
        payload: { presetId: 'old' },
      }),
      await app.inject({
        method: 'PUT',
        url: '/api/settings/sampler/active-preset',
        payload: { presetId: 'healthy' },
      }),
    ];

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200]);
    expect(await settings.samplerPreset('old')).toEqual(OUT_OF_RANGE_PRESET);
  });

  it('saving the out-of-range preset itself stores the values that were sent', async () => {
    const { app, settings } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/old',
      payload: { ...DEFAULT_SAMPLING_PARAMETERS, name: 'Старая', topK: 40, topP: 0.8 },
    });

    expect(response.statusCode).toBe(200);
    expect(SamplerPresetMutationResponseSchema.parse(response.json()).preset.topP).toBe(0.8);
    expect(await settings.samplerPreset('old')).toMatchObject({
      mirostat: 2,
      presence_penalty: 0,
      temperature: 1,
      top_k: 40,
      top_p: 0.8,
    });
  });
});

describe('a chat context override of 0', () => {
  const api = useTestApi();

  it('is saved, reads back and leaves the prompt without a budget, as a preset context of 0 does', async () => {
    const { app, settings } = api();
    await settings.useExternalProvider({ url: 'http://127.0.0.1:6021' });
    const createResponse = await app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Без предела' } });
    const { id: chatId } = CreateChatResponseSchema.parse(createResponse.json()).chat;

    const response = await app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/generation-settings`,
      payload: {
        additionalInstructions: null,
        samplerPresetId: null,
        sampling: { ...NO_SAMPLING_OVERRIDES, maxContextLength: 0 },
        systemPrompt: null,
      },
    });

    expect(response.statusCode).toBe(200);

    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    const previewResponse = await app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId, draftUserMessage: 'Привет' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());

    expect(GetChatSessionResponseSchema.parse(sessionResponse.json()).generationSettings.sampling).toEqual({
      ...NO_SAMPLING_OVERRIDES,
      maxContextLength: 0,
    });
    expect(preview.effectiveSettings.appliedChatOverrides.maxContextLength).toBe(true);
    expect(preview.diagnostics).toMatchObject({ budgetStatus: 'unlimited', contextWindow: { size: 0 } });
  });
});
