import fs from 'node:fs/promises';
import path from 'node:path';

import { type ChatGenerationSettingsDto, CreateChatResponseSchema } from '@immersion/contracts/chats';
import {
  type ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewResponseSchema,
} from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { chatGenerationSettingsFixture } from '../../../../test-support/chat-generation-settings-fixture.js';
import { FakeChatCompletionClient } from '../../../../test-support/fake-chat-completion-client.js';
import { seedRunningLlamaServer } from '../../../../test-support/llama-server-seeding.js';
import { runChatReplyJob } from '../../../../test-support/run-chat-reply-job.js';
import { storedSamplerPreset } from '../../../../test-support/stored-sampler-preset.js';
import { createTestApi, type TestApi } from '../../../../test-support/test-api.js';
import type { ChatCompletionRequest } from '../../application/chat-completion-client.js';

const MODEL = 'Автор/Квен-7B.gguf';
const SERVER_PORT = 6027;
const EXTERNAL_URL = 'http://127.0.0.1:6028';
const QUESTION = 'Где ворота в гавань, {{char}}?';
const GATE = 'Ворота заперты. '.repeat(600).trim();
const HARBOUR = 'Гавань замёрзла. '.repeat(120).trim();
const LONG_TURN = 'Метель не стихает. '.repeat(80).trim();
const TokenizeRequestSchema = z.object({ content: z.string() });

describe('the reply prompt preview and the request the provider receives', () => {
  let api: TestApi;
  let client: FakeChatCompletionClient;

  beforeEach(async () => {
    client = new FakeChatCompletionClient().reply({ content: 'За маяком.' });
    api = await createTestApi({ llamaServerBinary: true, overrides: { chatCompletionClient: client } });
    await api.settings.write({
      activePresetId: 'активный',
      modelPresetMap: { [MODEL]: 'для модели' },
      responseLanguage: 'ru',
      samplerPresets: [
        storedSamplerPreset('активный', 'Активный', { max_context_length: 32_768, max_length: 64, top_k: 11 }),
        storedSamplerPreset('для модели', 'Для модели', {
          max_context_length: 8192,
          max_length: 1024,
          temperature: 0.4,
          top_k: 22,
        }),
      ],
      userName: 'Вера',
    });
    await storeLibraryRecord('characters', 'Ингрид.json', { description: 'Смотрительница маяка.', name: 'Ингрид' });
    await storeLibraryRecord('worlds', 'Город.json', {
      entries: [{ content: GATE, keys: ['ворота'], priority: 1 }],
      name: 'Город',
    });
    await storeLibraryRecord('worlds', 'Порт.json', {
      entries: [{ content: HARBOUR, keys: ['гавань'], priority: 2 }],
      name: 'Порт',
    });
  });

  async function storeLibraryRecord(folder: string, fileName: string, record: object): Promise<void> {
    await fs.mkdir(path.join(api.dataRoot, folder), { recursive: true });
    await fs.writeFile(path.join(api.dataRoot, folder, fileName), JSON.stringify(record), 'utf8');
  }

  async function runModelOnBuiltinServer(contextSize: number): Promise<void> {
    const modelsDirectory = path.join(api.dataRoot, 'models');
    const modelPath = path.join(modelsDirectory, 'Автор', 'Квен-7B.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, 'gguf');
    await api.settings.patch({ backendMode: 'builtin', llmServerConfig: { modelsDirs: [modelsDirectory] } });
    await seedRunningLlamaServer(api, {
      launchConfig: { contextSize, flashAttention: false, gpuLayers: 0, threads: 0 },
      modelPath,
      port: SERVER_PORT,
    });
    api.http.on('POST', `http://127.0.0.1:${SERVER_PORT}/tokenize`, (request) => {
      const { content } = request.json(TokenizeRequestSchema);

      return Response.json({ tokens: Array.from({ length: Math.ceil(content.length / 3) }, (_, index) => index) });
    });
  }

  async function createChat(settings: Partial<ChatGenerationSettingsDto> = {}): Promise<string> {
    const created = await api.app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Ингрид.json', lorebookIds: ['Город.json', 'Порт.json'] },
    });
    const { id } = CreateChatResponseSchema.parse(created.json()).chat;
    const saved = await api.app.inject({
      method: 'PUT',
      url: `/api/chats/${id}/generation-settings`,
      payload: { ...chatGenerationSettingsFixture(settings) },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    await api.modules.chats.appendChatMessages(
      id,
      Array.from({ length: 8 }, (_, index) => ({
        content: `Ход ${index}. ${LONG_TURN}`,
        createdAt: `2026-01-01T00:00:0${index}.000Z`,
        role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      })),
    );

    return id;
  }

  async function previewOf(payload: { chatId: string; draftUserMessage?: string }) {
    const response = await api.app.inject({ method: 'POST', url: '/api/generation/chat-reply-preview', payload });
    expect(response.statusCode, response.body).toBe(200);

    return ChatReplyPromptPreviewResponseSchema.parse(response.json());
  }

  function shownRequest({ provider, request }: ChatReplyPromptPreviewResponse) {
    return {
      contextSize: provider.contextSize,
      maxTokens: request.maxTokens,
      messages: request.messages.map(({ content, role }) => ({ parts: [{ text: content, type: 'text' }], role })),
      model: provider.model,
      sampling: request.sampling,
    };
  }

  function sentRequests() {
    return client.requests.map(({ endpoint, maxTokens, messages, sampling }: ChatCompletionRequest) => ({
      contextSize: endpoint.contextSize,
      maxTokens,
      messages,
      model: endpoint.model,
      sampling,
    }));
  }

  it('are the same for a new message to a nested built-in model whose context holds neither every lorebook entry nor the whole history', async () => {
    await runModelOnBuiltinServer(4096);
    const chatId = await createChat();

    const preview = await previewOf({ chatId, draftUserMessage: QUESTION });
    await runChatReplyJob(api, { chatId, message: QUESTION });

    expect(sentRequests()).toEqual([shownRequest(preview)]);
    expect(preview.diagnostics).toMatchObject({
      budgetStatus: 'trimmed',
      droppedLorebookEntryCount: 1,
      tokenCountMethod: 'exact',
    });
    expect(preview.diagnostics.trimmedMessageCount).toBeGreaterThan(0);
    expect(preview.request.messages[0]?.content).toContain(`- (гавань): ${HARBOUR}`);
    expect(preview.request.messages.at(-1)).toEqual({ content: QUESTION, role: 'user' });
    expect(preview.effectiveSettings).toMatchObject({ modelBindingPresetId: 'для модели', modelName: MODEL });
    expect(client.requests[0]).toMatchObject({ maxTokens: 1024, sampling: { temperature: 0.4, topK: 22 } });
  });

  it('are the same for an answer by an external model without a reply limit, under the sampling and the instructions of the chat', async () => {
    await api.settings.useExternalProvider({ model: MODEL, url: EXTERNAL_URL });
    const chatId = await createChat({
      additionalInstructions: 'Пиши коротко, {{char}}.',
      sampling: {
        ...chatGenerationSettingsFixture().sampling,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 4096,
        maxTokens: 'unlimited',
        temperature: 1.3,
      },
    });
    await api.modules.chats.appendChatMessages(chatId, [
      { content: 'Замёрзла ли гавань?', createdAt: '2026-01-01T00:01:00.000Z', role: 'user' },
    ]);

    const preview = await previewOf({ chatId });
    await runChatReplyJob(api, { chatId, mode: 'answer' });

    expect(sentRequests()).toEqual([shownRequest(preview)]);
    expect(preview.diagnostics).toMatchObject({ budgetStatus: 'trimmed', tokenCountMethod: 'approximate' });
    expect(preview.effectiveSettings).toMatchObject({ samplerPresetId: 'для модели', samplerPresetName: 'Для модели' });
    expect(client.requests[0]).toMatchObject({ maxTokens: null, sampling: { temperature: 1.3, topK: 22 } });
  });
});
