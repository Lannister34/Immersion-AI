import path from 'node:path';

import {
  type ChatGenerationSettingsDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
} from '@immersion/contracts/chats';
import {
  ChatReplyPromptPreviewResponseSchema,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { chatGenerationSettingsFixture } from './test-support/chat-generation-settings-fixture.js';
import { snapshotDataRoot } from './test-support/data-root-snapshot.js';
import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import { openAiChatCompletion } from './test-support/provider-responses.js';
import { readStoredChatFile } from './test-support/stored-chat-file.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { useTestApi } from './test-support/use-test-api.js';
import { waitForWorldNotesUpdate } from './test-support/world-notes-updates.js';

const PROVIDER_URL = 'http://127.0.0.1:6023';
const COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const JOBS_URL = '/api/generation/chat-reply-jobs';
const MODEL = 'Автор/Квен-7B.gguf';
const DELETED_PRESET_ID = 'удалённый';
const ACTIVE_TOP_K = 11;
const BOUND_TOP_K = 22;
const DELETED_TOP_K = 33;
const NO_SAMPLING_OVERRIDES = chatGenerationSettingsFixture().sampling;

describe('a chat whose sampler preset was deleted', () => {
  const api = useTestApi();
  let modelAnswer: string;

  beforeEach(async () => {
    modelAnswer = 'Маяк погас.';
    await api().settings.write({
      activePresetId: 'активный',
      modelPresetMap: { [MODEL]: 'для модели' },
      samplerPresets: [
        storedSamplerPreset('первый', 'Первый в списке', { top_k: 1 }),
        storedSamplerPreset('активный', 'Активный', { top_k: ACTIVE_TOP_K }),
        storedSamplerPreset('для модели', 'Для модели', { top_k: BOUND_TOP_K }),
        storedSamplerPreset(DELETED_PRESET_ID, 'Удалённый', { top_k: DELETED_TOP_K }),
      ],
      userName: 'Вера',
    });
    await api().settings.useExternalProvider({ model: MODEL, url: PROVIDER_URL });
    api().http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion(modelAnswer));
  });

  async function send(method: 'DELETE' | 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) {
    const response = await api().app.inject({ method, url, ...(payload ? { payload } : {}) });

    return { body: response.json<unknown>(), status: response.statusCode };
  }

  function saveSettings(chatId: string, settings: Partial<ChatGenerationSettingsDto>) {
    return send('PUT', `/api/chats/${chatId}/generation-settings`, { ...chatGenerationSettingsFixture(settings) });
  }

  async function createChatWithDeletedPreset(settings: Partial<ChatGenerationSettingsDto> = {}): Promise<string> {
    const created = await send('POST', '/api/chats', { title: 'Ночная гавань' });
    const { id } = CreateChatResponseSchema.parse(created.body).chat;
    expect((await saveSettings(id, { ...settings, samplerPresetId: DELETED_PRESET_ID })).status).toBe(200);
    const deleted = await send('DELETE', `/api/settings/sampler/presets/${encodeURIComponent(DELETED_PRESET_ID)}`);
    expect(deleted.status).toBe(200);

    return id;
  }

  async function addTurns(chatId: string, ...roles: ('assistant' | 'user')[]): Promise<void> {
    await api().modules.chats.appendChatMessages(
      chatId,
      roles.map((role, index) => ({ content: `Ход ${index}.`, createdAt: `2026-01-01T00:00:0${index}.000Z`, role })),
    );
  }

  async function readSession(chatId: string) {
    return GetChatSessionResponseSchema.parse((await send('GET', `/api/chats/${chatId}`)).body);
  }

  async function readStoredPresetId(chatId: string): Promise<unknown> {
    const file = path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);

    return (await readStoredChatFile(file)).header.generation_settings?.sampler_preset_id;
  }

  async function runJob(url: string, payload: Record<string, unknown>): Promise<void> {
    const started = await send('POST', url, payload);
    expect(started.status).toBe(202);
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(started.body);
    await waitForGenerationJob(api(), job.id, 'completed');
  }

  async function runWaited(url: string, payload: Record<string, unknown>): Promise<void> {
    expect((await send('POST', url, payload)).status).toBe(200);
  }

  async function refreshWorldNotes(chatId: string): Promise<void> {
    modelAnswer = 'NO_CHANGES';
    expect((await send('PUT', `/api/chats/${chatId}/world-notes/enabled`, { enabled: true })).status).toBe(200);
    expect((await send('POST', `/api/generation/world-notes/${chatId}/refresh`)).status).toBe(202);
    const status = await waitForWorldNotesUpdate(api().modules.generation.worldNotesUpdates, chatId);
    expect(status.state).toBe('idle');
  }

  async function preview(chatId: string) {
    const { body, status } = await send('POST', '/api/generation/chat-reply-preview', { chatId });
    expect(status).toBe(200);

    return ChatReplyPromptPreviewResponseSchema.parse(body);
  }

  it.each<{
    operation: string;
    run: (chatId: string) => Promise<void>;
    turns: ('assistant' | 'user')[];
  }>([
    {
      operation: 'a reply that is waited for',
      run: (chatId) => runWaited('/api/generation/chat-reply', { chatId, message: 'Что с маяком?' }),
      turns: [],
    },
    { operation: 'a reply', run: (chatId) => runJob(JOBS_URL, { chatId, message: 'Что с маяком?' }), turns: [] },
    {
      operation: 'a continuation',
      run: (chatId) => runJob(JOBS_URL, { chatId, mode: 'continue' }),
      turns: ['user', 'assistant'],
    },
    { operation: 'an answer', run: (chatId) => runJob(JOBS_URL, { chatId, mode: 'answer' }), turns: ['user'] },
    {
      operation: 'a regeneration',
      run: (chatId) => runJob(`${JOBS_URL}/regenerate`, { chatId }),
      turns: ['user', 'assistant'],
    },
    {
      operation: 'a first message',
      run: (chatId) => runWaited('/api/generation/first-message', { chatId }),
      turns: [],
    },
    {
      operation: 'a title',
      run: (chatId) => runWaited('/api/generation/chat-title', { chatId }),
      turns: ['user', 'assistant'],
    },
    { operation: 'a world notes update', run: refreshWorldNotes, turns: ['user', 'assistant'] },
  ])('gets $operation with the preset bound to the model and keeps the stored id', async ({ run, turns }) => {
    const chatId = await createChatWithDeletedPreset();
    await addTurns(chatId, ...turns);

    await run(chatId);

    expect(api().http.requestLines()).toEqual([`POST ${COMPLETIONS_URL}`]);
    expect(readProviderChatRequest(api().http)).toMatchObject({ top_k: BOUND_TOP_K });
    expect(await readStoredPresetId(chatId)).toBe(DELETED_PRESET_ID);
  });

  it('gets a reply with the active preset when the model has none, under the overrides of the chat', async () => {
    await api().settings.patch({ modelPresetMap: {} });
    const chatId = await createChatWithDeletedPreset({ sampling: { ...NO_SAMPLING_OVERRIDES, temperature: 0.4 } });

    await runJob(JOBS_URL, { chatId, message: 'Что с маяком?' });

    expect(readProviderChatRequest(api().http)).toMatchObject({ temperature: 0.4, top_k: ACTIVE_TOP_K });
  });

  it('previews the preset the reply will use and names the ignored one', async () => {
    const chatId = await createChatWithDeletedPreset();

    expect((await preview(chatId)).effectiveSettings).toMatchObject({
      ignoredChatSamplerPresetId: DELETED_PRESET_ID,
      inheritedSamplerPreset: { id: 'для модели', source: 'model_binding' },
      modelBindingPresetId: 'для модели',
      samplerPresetId: 'для модели',
      samplerPresetSource: 'model_binding',
    });
  });

  it('previews the active preset while no model is ready, since the binding is unknown until then', async () => {
    const chatId = await createChatWithDeletedPreset();
    await api().settings.patch({ backendMode: 'builtin' });

    expect((await preview(chatId)).effectiveSettings).toMatchObject({
      ignoredChatSamplerPresetId: DELETED_PRESET_ID,
      inheritedSamplerPreset: { id: 'активный', source: 'active_preset' },
      modelBindingPresetId: null,
      modelName: null,
      samplerPresetId: 'активный',
      samplerPresetSource: 'active_preset',
    });
  });

  it('saves its other settings and keeps the id, until another preset or none is chosen', async () => {
    const chatId = await createChatWithDeletedPreset();
    const edited = { additionalInstructions: 'Пиши короче.', samplerPresetId: DELETED_PRESET_ID };

    expect((await saveSettings(chatId, edited)).status).toBe(200);
    expect((await readSession(chatId)).generationSettings).toMatchObject(edited);
    expect(await readStoredPresetId(chatId)).toBe(DELETED_PRESET_ID);

    expect((await saveSettings(chatId, { samplerPresetId: null })).status).toBe(200);
    const before = await snapshotDataRoot(api().dataRoot);
    const returned = await saveSettings(chatId, { samplerPresetId: DELETED_PRESET_ID });

    expect(returned).toMatchObject({ body: { code: 'invalid_chat_generation_settings' }, status: 400 });
    expect(await snapshotDataRoot(api().dataRoot)).toEqual(before);
  });

  it('refuses another preset that does not exist and writes nothing', async () => {
    const chatId = await createChatWithDeletedPreset();
    const before = await snapshotDataRoot(api().dataRoot);

    const refused = await saveSettings(chatId, { additionalInstructions: 'Короче.', samplerPresetId: 'неизвестный' });

    expect(refused).toEqual({
      body: { code: 'invalid_chat_generation_settings', message: 'Предустановка не найдена: неизвестный' },
      status: 400,
    });
    expect(await snapshotDataRoot(api().dataRoot)).toEqual(before);
  });

  it('still refuses overrides whose reply limit reaches the context size', async () => {
    const chatId = await createChatWithDeletedPreset();

    const refused = await saveSettings(chatId, {
      samplerPresetId: DELETED_PRESET_ID,
      sampling: { ...NO_SAMPLING_OVERRIDES, maxContextLength: 4096, maxTokens: 4096 },
    });

    expect(refused).toMatchObject({ body: { code: 'reply_limit_exceeds_context' }, status: 400 });
  });
});
