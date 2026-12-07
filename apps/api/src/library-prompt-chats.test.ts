import fs from 'node:fs/promises';
import path from 'node:path';

import {
  BranchChatResponseSchema,
  type ChatGenerationSettingsDto,
  type ChatSessionDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  ImportChatResponseSchema,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { type LibraryPromptDetailDto, LibraryPromptDetailResponseSchema } from '@immersion/contracts/prompt-library';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { buildPng } from './test-support/png-image.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const BUILT_IN_ID = 'builtin-game-master-by-image';

const StoredHeaderSchema = z.looseObject({ generation_settings: z.looseObject({}) });

const NO_SAMPLING_OVERRIDES: ChatGenerationSettingsDto['sampling'] = {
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

describe('library prompts in chats', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api().settings.write({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'vision-model', url: PROVIDER_URL } },
      userName: 'Алексей',
    });
    api().http.on('POST', `${PROVIDER_URL}/v1/chat/completions`, () =>
      Response.json({ choices: [{ message: { content: 'Туман над гаванью.' } }] }),
    );
  });

  async function createPrompt(name: string, text: string): Promise<LibraryPromptDetailDto> {
    const response = await api().app.inject({ method: 'POST', url: '/api/prompt-library', payload: { name, text } });
    return LibraryPromptDetailResponseSchema.parse(response.json()).prompt;
  }

  async function createChat(payload: Record<string, unknown>): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload });
    expect(response.statusCode).toBe(201);
    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function readSession(chatId: string): Promise<ChatSessionDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    expect(response.statusCode).toBe(200);
    return GetChatSessionResponseSchema.parse(response.json());
  }

  function chatFilePath(chatId: string, folder = '_no_character_'): string {
    return path.join(api().dataRoot, 'chats', folder, `${chatId}.jsonl`);
  }

  async function readStoredHeader(chatId: string): Promise<z.infer<typeof StoredHeaderSchema>> {
    const [header = ''] = (await fs.readFile(chatFilePath(chatId), 'utf8')).split('\n');
    return StoredHeaderSchema.parse(JSON.parse(header));
  }

  function saveSettings(chatId: string, settings: Record<string, unknown>) {
    return api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/generation-settings`,
      payload: { additionalInstructions: null, samplerPresetId: null, sampling: NO_SAMPLING_OVERRIDES, ...settings },
    });
  }

  async function importChatFile(content: string): Promise<string> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: { contentBase64: Buffer.from(content, 'utf8').toString('base64') },
    });
    expect(response.statusCode).toBe(201);
    return ImportChatResponseSchema.parse(response.json()).chat.id;
  }

  async function sendImageOnly(chatId: string): Promise<void> {
    const upload = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/attachments`,
      payload: { contentBase64: buildPng().toString('base64'), mimeType: 'image/png' },
    });
    const attachment = UploadChatAttachmentResponseSchema.parse(upload.json()).attachment;
    const reply = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { attachmentIds: [attachment.id], chatId, message: '' },
    });
    expect(reply.statusCode).toBe(200);
  }

  it('starts a free chat with a copy of the built-in game master and sends it with an image-only message', async () => {
    const chatId = await createChat({ systemPromptId: BUILT_IN_ID });
    const session = await readSession(chatId);
    const builtIn = LibraryPromptDetailResponseSchema.parse(
      (await api().app.inject({ method: 'GET', url: `/api/prompt-library/${BUILT_IN_ID}` })).json(),
    ).prompt;

    expect(session).toMatchObject({ characterId: null, characterName: null, scenarioId: null });
    expect(session.chat.title).toBe('Гейм-мастер по картинке');
    expect(session.generationSettings).toMatchObject({
      systemPrompt: builtIn.text,
      systemPromptOrigin: { baselineRevision: builtIn.revision, baselineText: builtIn.text, promptId: BUILT_IN_ID },
    });

    await sendImageOnly(chatId);

    const sent = readProviderChatRequest(api().http);
    expect(sent.messages[0]).toEqual({
      content: builtIn.text.replaceAll('{{user}}', 'Алексей'),
      role: 'system',
    });
    expect(sent.messages.at(-1)).toEqual({
      content: [{ image_url: { url: `data:image/png;base64,${buildPng().toString('base64')}` }, type: 'image_url' }],
      role: 'user',
    });
  });

  it('refuses to start a chat from a prompt that is not in the library and creates none', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { systemPromptId: 'Пропавший.json' },
    });

    expect(response.statusCode).toBe(404);
    expect(ApiProblemSchema.parse(response.json()).code).toBe('library_prompt_not_found');
    const list = await api().app.inject({ method: 'GET', url: '/api/chats' });
    expect(list.json()).toEqual({ items: [] });
  });

  it('refuses to start a chat from an id that leaves the prompts folder and creates none', async () => {
    await fs.writeFile(
      path.join(api().dataRoot, 'escape.json'),
      JSON.stringify({ name: 'Снаружи', text: 'Чужой текст.' }),
      'utf8',
    );

    const statuses: number[] = [];
    for (const systemPromptId of ['../escape.json', '..\\escape.json', '..']) {
      const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { systemPromptId } });
      statuses.push(response.statusCode);
    }

    expect(new Set(statuses)).toEqual(new Set([400]));
    const list = await api().app.inject({ method: 'GET', url: '/api/chats' });
    expect(list.json()).toMatchObject({ items: [] });
  });

  it('sends a library prompt in a character chat without the card, substituting {{user}} and {{char}}', async () => {
    const charactersDirectory = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDirectory, { recursive: true });
    await fs.writeFile(
      path.join(charactersDirectory, 'Aria.json'),
      JSON.stringify({ description: 'Скульпторша из Петербурга.', name: 'Ария', scenario: 'Мастерская вечером.' }),
      'utf8',
    );
    const prompt = await createPrompt('Рассказчик', 'Ты {{char}}, рассказчик для {{user}}.');
    const chatId = await createChat({ characterId: 'Aria.json', systemPromptId: prompt.id });

    const reply = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Начнём.' },
    });

    expect(reply.statusCode).toBe(200);
    const sent = readProviderChatRequest(api().http);
    expect(sent.messages.filter((message) => message.role === 'system')).toEqual([
      { content: 'Ты Ария, рассказчик для Алексей.', role: 'system' },
    ]);
    expect(JSON.stringify(sent.messages)).not.toContain('Скульпторша');
    expect(JSON.stringify(sent.messages)).not.toContain('Мастерская вечером');
  });

  it('renders {{char}} as nothing in a free chat, which has no character', async () => {
    const prompt = await createPrompt('Без персонажа', 'Ты {{char}}.');
    const chatId = await createChat({ systemPromptId: prompt.id });

    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Кто ты?' },
    });

    expect(readProviderChatRequest(api().http).messages[0]).toEqual({ content: 'Ты .', role: 'system' });
  });

  it('stores the origin with a chat edit, drops it with the copy, and reads an omitted origin as none', async () => {
    const prompt = await createPrompt('Ведущий', 'Исходный текст.');
    const chatId = await createChat({ systemPromptId: prompt.id });
    const origin = { baselineRevision: prompt.revision, baselineText: prompt.text, promptId: prompt.id };

    const edited = await saveSettings(chatId, {
      systemPrompt: 'Текст, правленный в чате.',
      systemPromptOrigin: origin,
    });
    expect(edited.statusCode).toBe(200);
    expect((await readSession(chatId)).generationSettings).toMatchObject({
      systemPrompt: 'Текст, правленный в чате.',
      systemPromptOrigin: origin,
    });
    expect((await readStoredHeader(chatId)).generation_settings).toMatchObject({
      system_prompt: 'Текст, правленный в чате.',
      system_prompt_origin: { baseline_revision: prompt.revision, baseline_text: prompt.text, prompt_id: prompt.id },
    });

    const emptied = await saveSettings(chatId, { systemPrompt: '', systemPromptOrigin: origin });
    expect(emptied.statusCode).toBe(200);
    expect((await readSession(chatId)).generationSettings).toMatchObject({
      systemPrompt: '',
      systemPromptOrigin: origin,
    });

    await saveSettings(chatId, { systemPrompt: null, systemPromptOrigin: origin });
    expect((await readSession(chatId)).generationSettings).toMatchObject({
      systemPrompt: null,
      systemPromptOrigin: null,
    });

    await saveSettings(chatId, { systemPrompt: 'Свой текст.' });
    expect((await readSession(chatId)).generationSettings).toMatchObject({
      systemPrompt: 'Свой текст.',
      systemPromptOrigin: null,
    });
  });

  it('keeps the copy and its origin when the source prompt is deleted, and carries both into a branch', async () => {
    const prompt = await createPrompt('Ведущий', 'Исходный текст.');
    const chatId = await createChat({ systemPromptId: prompt.id });
    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Привет.' },
    });

    await api().app.inject({ method: 'DELETE', url: `/api/prompt-library/${encodeURIComponent(prompt.id)}` });
    const branched = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/branch`,
      payload: { throughMessageIndex: 1 },
    });
    const branchId = BranchChatResponseSchema.parse(branched.json()).chat.id;

    const expected = {
      systemPrompt: 'Исходный текст.',
      systemPromptOrigin: { baselineRevision: prompt.revision, baselineText: prompt.text, promptId: prompt.id },
    };
    expect((await readSession(chatId)).generationSettings).toMatchObject(expected);
    expect((await readSession(branchId)).generationSettings).toMatchObject(expected);
  });

  it('opens a chat whose stored origin is malformed, keeping its prompt and reading the origin as none', async () => {
    const prompt = await createPrompt('Ведущий', 'Исходный текст.');
    const chatId = await createChat({ systemPromptId: prompt.id });
    const [header = '', ...rest] = (await fs.readFile(chatFilePath(chatId), 'utf8')).split('\n');
    const parsed = StoredHeaderSchema.parse(JSON.parse(header));
    const broken = {
      ...parsed,
      generation_settings: { ...parsed.generation_settings, system_prompt_origin: { prompt_id: '../escape.json' } },
    };
    await fs.writeFile(chatFilePath(chatId), [JSON.stringify(broken), ...rest].join('\n'), 'utf8');

    expect((await readSession(chatId)).generationSettings).toMatchObject({
      systemPrompt: 'Исходный текст.',
      systemPromptOrigin: null,
    });
    await readSession(chatId);
    const warnings = api().logs.lines.filter(
      (line) => line.level === 'warn' && line.key === 'generation_settings.system_prompt_origin',
    );
    expect(warnings).toEqual([expect.objectContaining({ chatId })]);
  });

  it('carries the copy and its origin through an export and an import', async () => {
    const prompt = await createPrompt('Ведущий', 'Исходный текст.');
    const chatId = await createChat({ systemPromptId: prompt.id });
    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Привет.' },
    });
    const exported = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}/export` });
    expect(exported.statusCode).toBe(200);

    const importedId = await importChatFile(exported.body);

    expect(importedId).not.toBe(chatId);
    expect((await readSession(importedId)).generationSettings).toMatchObject({
      systemPrompt: 'Исходный текст.',
      systemPromptOrigin: { baselineRevision: prompt.revision, baselineText: prompt.text, promptId: prompt.id },
    });
  });

  it('imports a chat whose origin is malformed with its prompt, dropping the origin without a warning', async () => {
    const prompt = await createPrompt('Ведущий', 'Исходный текст.');
    const chatId = await createChat({ systemPromptId: prompt.id });
    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Привет.' },
    });
    const exported = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}/export` });
    const [header = '', ...rest] = exported.body.split('\n');
    const parsed = StoredHeaderSchema.parse(JSON.parse(header));
    const broken = {
      ...parsed,
      generation_settings: { ...parsed.generation_settings, system_prompt_origin: { prompt_id: '../escape.json' } },
    };

    const importedId = await importChatFile([JSON.stringify(broken), ...rest].join('\n'));

    expect((await readSession(importedId)).generationSettings).toMatchObject({
      systemPrompt: 'Исходный текст.',
      systemPromptOrigin: null,
    });
    expect((await readStoredHeader(importedId)).generation_settings).toMatchObject({
      system_prompt: 'Исходный текст.',
      system_prompt_origin: null,
    });
    const warnings = api().logs.lines.filter(
      (line) => line.level === 'warn' && line.key === 'generation_settings.system_prompt_origin',
    );
    expect(warnings).toEqual([]);
  });
});
