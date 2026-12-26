import fs from 'node:fs/promises';
import path from 'node:path';

import { CreateChatResponseSchema, UploadChatAttachmentResponseSchema } from '@immersion/contracts/chats';
import { ChatReplyPromptPreviewResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildPng } from '../../../../test-support/png-image.js';
import { storedSamplerPreset } from '../../../../test-support/stored-sampler-preset.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6016';

describe('chat reply preview route', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
  });

  async function createChatWithHistory(): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Бюджет' } });
    const { id } = CreateChatResponseSchema.parse(response.json()).chat;
    await api().modules.chats.appendChatMessages(id, [
      { content: 'Привет.', createdAt: '2026-01-01T00:00:00.000Z', role: 'user' },
      { content: 'Здравствуй.', createdAt: '2026-01-01T00:00:01.000Z', role: 'assistant' },
    ]);

    return id;
  }

  it.each([
    ['reply-exceeds-context', { max_context_length: 4096, max_length: 4096 }, 0],
    ['system-exceeds-budget', { max_context_length: 4096, max_length: 4095 }, 1],
  ])('the preview reports budgetStatus %s without throwing and shows the fixed parts', async (budgetStatus, limits, promptBudget) => {
    await api().settings.patch({
      activePresetId: 'tight',
      modelPresetMap: {},
      samplerPresets: [storedSamplerPreset('tight', 'Тесный', limits)],
    });
    const chatId = await createChatWithHistory();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId, draftUserMessage: 'Как дела?' },
    });

    expect(response.statusCode, response.body).toBe(200);
    const preview = ChatReplyPromptPreviewResponseSchema.parse(response.json());
    expect(preview.diagnostics).toMatchObject({
      budgetStatus,
      tokenEstimate: { promptBudget, replyReservation: limits.max_length },
      trimmedMessageCount: 2,
    });
    expect(preview.request.messages.map((message) => message.content)).toEqual(['Как дела?']);
  });

  it('an image-only message appears in the preview and is counted approximately without reading its file', async () => {
    const { app, dataRoot, logs, modules } = api();
    const chatId = await createChatWithHistory();
    const uploaded = await app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/attachments`,
      payload: { contentBase64: buildPng().toString('base64'), mimeType: 'image/png' },
    });
    const { attachment } = UploadChatAttachmentResponseSchema.parse(uploaded.json());
    await modules.chats.appendUserMessage(chatId, {
      attachmentIds: [attachment.id],
      content: '',
      createdAt: '2026-01-01T00:00:02.000Z',
    });
    await fs.rm(path.join(dataRoot, 'chats', '_no_character_', `${chatId}.files`, attachment.id));

    const response = await app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId },
    });

    expect(response.statusCode, response.body).toBe(200);
    const preview = ChatReplyPromptPreviewResponseSchema.parse(response.json());
    expect(preview.request.messages).toEqual([
      { content: 'Привет.', role: 'user' },
      { content: 'Здравствуй.', role: 'assistant' },
      { content: '', role: 'user' },
    ]);
    expect(preview.diagnostics).toMatchObject({ tokenCountMethod: 'approximate', transcriptMessageCount: 3 });
    expect(preview.diagnostics.tokenEstimate.transcriptAfterTrim).toBeGreaterThan(1024);
    expect(logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });
});
