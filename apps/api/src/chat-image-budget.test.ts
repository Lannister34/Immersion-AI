import fs from 'node:fs/promises';
import path from 'node:path';

import {
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import {
  ChatReplyPromptPreviewResponseSchema,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { beforeEach, describe, expect, it } from 'vitest';

import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { buildPng } from './test-support/png-image.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import { openAiChatCompletion } from './test-support/provider-responses.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const CREATED_AT = '2026-01-01T00:00:00.000Z';

describe('images in the context budget of a chat', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
    await usePreset(1024);
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Ответ.'));
  });

  async function usePreset(maxLength: number | 'unlimited') {
    await api().settings.patch({
      activePresetId: 'small',
      modelPresetMap: {},
      samplerPresets: [
        storedSamplerPreset('small', 'Маленький', {
          context_trim_strategy: 'trim_start',
          max_context_length: 4096,
          max_length: maxLength,
        }),
      ],
    });
  }

  async function createChat(): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Картинки' } });

    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function uploadImage(chatId: string): Promise<string> {
    const response = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/attachments`,
      payload: { contentBase64: buildPng().toString('base64'), mimeType: 'image/png' },
    });

    return UploadChatAttachmentResponseSchema.parse(response.json()).attachment.id;
  }

  async function uploadImages(chatId: string, count: number): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      ids.push(await uploadImage(chatId));
    }

    return ids;
  }

  async function appendImageTurn(chatId: string, content: string): Promise<string> {
    const attachmentId = await uploadImage(chatId);
    await api().modules.chats.appendUserMessage(chatId, {
      attachmentIds: [attachmentId],
      content,
      createdAt: CREATED_AT,
    });

    return attachmentId;
  }

  async function appendReply(chatId: string, content: string): Promise<void> {
    await api().modules.chats.appendChatMessages(chatId, [{ content, createdAt: CREATED_AT, role: 'assistant' }]);
  }

  async function createChatWithThreeImageTurns(): Promise<{ chatId: string; oldestImageId: string }> {
    const chatId = await createChat();
    const oldestImageId = await appendImageTurn(chatId, 'Первая.');
    await appendReply(chatId, 'Вижу первую.');
    await appendImageTurn(chatId, 'Вторая.');
    await appendReply(chatId, 'Вижу вторую.');
    await appendImageTurn(chatId, 'Третья.');

    return { chatId, oldestImageId };
  }

  async function readMessageContents(chatId: string): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });

    return GetChatSessionResponseSchema.parse(response.json()).messages.map(({ content }) => content);
  }

  async function preview(chatId: string) {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId },
    });

    return ChatReplyPromptPreviewResponseSchema.parse(response.json());
  }

  function sentMessages(): string {
    const completionIndex = api().http.requests.findIndex(({ url }) => url.endsWith('/v1/chat/completions'));

    return JSON.stringify(readProviderChatRequest(api().http, completionIndex).messages);
  }

  function sentImageCount(): number {
    return sentMessages().split('"image_url":').length - 1;
  }

  function missingImageWarnings() {
    return api().logs.lines.filter((line) => line.level === 'warn' && line.attachmentId !== undefined);
  }

  it.each([
    { mode: 'answer', path: '/api/generation/chat-reply-jobs', storedReply: false },
    { mode: 'continue', path: '/api/generation/chat-reply-jobs', storedReply: true },
    { mode: 'regenerate', path: '/api/generation/chat-reply-jobs/regenerate', storedReply: true },
  ])('$mode trims the oldest image turn, sends the other two images and never reads the trimmed one', async ({
    mode,
    path: url,
    storedReply,
  }) => {
    const { chatId, oldestImageId } = await createChatWithThreeImageTurns();
    if (storedReply) {
      await appendReply(chatId, 'Вижу третью');
    }
    await fs.rm(path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.files`, oldestImageId));
    const shown = await preview(chatId);

    const started = await api().app.inject({
      method: 'POST',
      url,
      payload: mode === 'regenerate' ? { chatId } : { chatId, mode },
    });
    expect(started.statusCode, started.body).toBe(202);
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(started.json());
    await waitForGenerationJob(api(), job.id, 'completed');

    expect(shown.diagnostics).toMatchObject({ budgetStatus: 'trimmed', tokenCountMethod: 'approximate' });
    expect(shown.request.messages.map(({ content }) => content)).not.toContain('Первая.');
    expect(sentImageCount()).toBe(2);
    expect(sentMessages()).not.toContain('Первая.');
    expect(missingImageWarnings()).toEqual([]);
  });

  it('refuses a message whose images alone exceed the budget before storing it, and names their cost', async () => {
    const chatId = await createChat();
    const attachmentIds = await uploadImages(chatId, 4);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { attachmentIds, chatId, message: 'Сравни.' },
    });

    expect(response.statusCode).toBe(409);
    const problem = ApiProblemSchema.parse(response.json());
    expect(problem.code).toBe('prompt_exceeds_context');
    expect(problem.message).toContain('из них изображения — примерно 4096');
    expect(problem.message).toContain('Уменьшите лимит ответа, число изображений или системный промпт');
    expect(await readMessageContents(chatId)).toEqual([]);
    expect(api().http.requests).toEqual([]);
  });

  it('does not name images in the refusal of a long text sent after an image', async () => {
    const chatId = await createChat();
    await appendImageTurn(chatId, 'Первая.');

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId, message: 'слово '.repeat(3000) },
    });

    expect(response.statusCode).toBe(409);
    const problem = ApiProblemSchema.parse(response.json());
    expect(problem.code).toBe('prompt_exceeds_context');
    expect(problem.message).not.toContain('изображени');
    expect(await readMessageContents(chatId)).toEqual(['Первая.']);
  });

  it('counts and still sends a stored image to a model reported as text-only', async () => {
    await api().settings.patch({
      activeProvider: 'openai',
      providerConfigs: {
        openai: { apiKey: 'sk-test', model: 'gpt-3.5-turbo', url: 'https://api.openai.com/v1' },
      },
    });
    api().http.on('POST', 'https://api.openai.com/v1/chat/completions', () => openAiChatCompletion('Ответ.'));
    const chatId = await createChat();
    await appendImageTurn(chatId, 'Что тут?');

    const shown = await preview(chatId);
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, mode: 'answer' },
    });

    expect(shown.provider.readiness.visionSupport).toBe('unsupported');
    expect(shown.diagnostics.tokenCountMethod).toBe('approximate');
    expect(shown.diagnostics.tokenEstimate.finalTotal).toBeGreaterThan(1024);
    expect(response.statusCode, response.body).toBe(200);
    expect(sentImageCount()).toBe(1);
  });

  it('still sends a message whose images exceed the budget when there is no reply limit', async () => {
    await usePreset('unlimited');
    const chatId = await createChat();
    const attachmentIds = await uploadImages(chatId, 4);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { attachmentIds, chatId, message: 'Сравни.' },
    });

    expect(response.statusCode, response.body).toBe(200);
    expect(sentImageCount()).toBe(4);
  });
});
