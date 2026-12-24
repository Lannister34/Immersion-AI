import path from 'node:path';

import {
  type ChatSamplingOverridesDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
} from '@immersion/contracts/chats';
import { SamplerPresetMutationResponseSchema, SettingsOverviewResponseSchema } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { readStoredChatFile } from './test-support/stored-chat-file.js';
import { useTestApi } from './test-support/use-test-api.js';

const SAMPLING = {
  contextTrimStrategy: 'trim_start',
  maxContextLength: 16_384,
  maxTokens: 321,
  minP: 0.05,
  presencePenalty: -0.25,
  repeatPenalty: 1.12,
  repeatPenaltyRange: 256,
  temperature: 0.33,
  topK: 12,
  topP: 0.77,
} as const satisfies ChatSamplingOverridesDto;

const STORED_SAMPLING = {
  context_trim_strategy: 'trim_start',
  max_context_length: 16_384,
  max_length: 321,
  min_p: 0.05,
  presence_penalty: -0.25,
  rep_pen: 1.12,
  rep_pen_range: 256,
  temperature: 0.33,
  top_k: 12,
  top_p: 0.77,
};

describe('stored sampling values', () => {
  const api = useTestApi();

  it('round-trips every sampling key through the preset codec and the chat header codec', async () => {
    const { app, dataRoot, settings } = api();

    const presetResponse = await app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...SAMPLING, name: 'Round trip' },
    });
    const { preset } = SamplerPresetMutationResponseSchema.parse(presetResponse.json());
    const chatResponse = await app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Туда и обратно' } });
    const { chat } = CreateChatResponseSchema.parse(chatResponse.json());
    const settingsResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${chat.id}/generation-settings`,
      payload: { additionalInstructions: null, samplerPresetId: preset.id, sampling: SAMPLING, systemPrompt: null },
    });

    expect(settingsResponse.statusCode).toBe(200);

    const storedChat = await readStoredChatFile(path.join(dataRoot, 'chats', '_no_character_', `${chat.id}.jsonl`));

    expect(await settings.samplerPreset(preset.id)).toEqual({ ...STORED_SAMPLING, id: preset.id, name: 'Round trip' });
    expect(storedChat.header.generation_settings).toMatchObject({ sampling: STORED_SAMPLING });

    const overviewResponse = await app.inject({ method: 'GET', url: '/api/settings/overview' });
    const overview = SettingsOverviewResponseSchema.parse(overviewResponse.json());
    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${chat.id}` });
    const session = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(overview.sampler.presets).toContainEqual({ ...SAMPLING, id: preset.id, name: 'Round trip' });
    expect(session.generationSettings.sampling).toEqual(SAMPLING);
  });
});
