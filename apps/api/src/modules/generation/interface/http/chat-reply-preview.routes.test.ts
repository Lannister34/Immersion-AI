import fs from 'node:fs/promises';
import path from 'node:path';

import { CreateChatResponseSchema, UploadChatAttachmentResponseSchema } from '@immersion/contracts/chats';
import { ChatReplyPromptPreviewResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { chatGenerationSettingsFixture } from '../../../../test-support/chat-generation-settings-fixture.js';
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

  it('a chat with its own preset still names the preset bound to the model as the inherited one', async () => {
    const model = 'Автор/Квен-7B.gguf';
    await api().settings.patch({
      activePresetId: 'активный',
      modelPresetMap: { [model]: 'для модели' },
      samplerPresets: [storedSamplerPreset('активный', 'Активный'), storedSamplerPreset('для модели', 'Для модели')],
    });
    await api().settings.useExternalProvider({ model, url: PROVIDER_URL });
    const chatId = await createChatWithHistory();
    const saved = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/generation-settings`,
      payload: { ...chatGenerationSettingsFixture({ samplerPresetId: 'активный' }) },
    });
    expect(saved.statusCode, saved.body).toBe(200);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId },
    });

    expect(response.statusCode, response.body).toBe(200);
    expect(ChatReplyPromptPreviewResponseSchema.parse(response.json()).effectiveSettings).toMatchObject({
      inheritedSamplerPreset: { id: 'для модели', source: 'model_binding' },
      modelBindingPresetId: null,
      samplerPresetId: 'активный',
      samplerPresetSource: 'chat_preset',
    });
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

  it('a chat whose card was deleted keeps playing the stored character name', async () => {
    const { app, dataRoot, settings } = api();
    await settings.patch({ responseLanguage: 'ru', systemPromptTemplate: '', userName: 'Вера', userPersona: '' });
    const charactersDir = path.join(dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Ингрид.json'),
      JSON.stringify({ description: 'Смотрительница маяка.', name: 'Ингрид' }),
      'utf8',
    );
    const created = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Ингрид.json' },
    });
    const { id } = CreateChatResponseSchema.parse(created.json()).chat;
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/characters/${encodeURIComponent('Ингрид.json')}`,
    });
    expect(deleted.statusCode, deleted.body).toBeLessThan(300);

    const response = await app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: id, draftUserMessage: 'Ты здесь?' },
    });

    expect(response.statusCode, response.body).toBe(200);
    expect(ChatReplyPromptPreviewResponseSchema.parse(response.json()).diagnostics.systemPromptText).toBe(
      [
        'You are Ингрид, a character in an immersive role-play with Вера.',
        'Stay fully in character as Ингрид. Reply in first person and never refer to yourself as an AI or assistant.',
        'Answer in Russian unless the user explicitly asks for another language.',
      ].join('\n\n'),
    );
  });

  it('a deleted card and scenario and a damaged lorebook are reported in the diagnostics', async () => {
    const { app, dataRoot } = api();
    const chatsDir = path.join(dataRoot, 'chats', '_no_character_');
    const worldsDir = path.join(dataRoot, 'worlds');
    await fs.mkdir(chatsDir, { recursive: true });
    await fs.mkdir(worldsDir, { recursive: true });
    await fs.writeFile(path.join(worldsDir, 'Битая.json'), '{"entries": [', 'utf8');
    await fs.writeFile(
      path.join(worldsDir, 'Гавань.json'),
      JSON.stringify({ entries: [{ content: 'Ёлка стоит у причала.', keys: ['ёлка'] }], name: 'Гавань' }),
      'utf8',
    );
    const storeChat = (id: string, links: Record<string, unknown>): Promise<void> =>
      fs.writeFile(
        path.join(chatsDir, `${id}.jsonl`),
        `${JSON.stringify({ chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z' }, user_name: 'Вера', ...links })}\n`,
        'utf8',
      );
    await storeChat('lost-links', {
      character_id: 'Удалена.json',
      character_name: 'Ингрид',
      lorebook_ids: ['Битая.json', 'Гавань.json', 'Удалённая.json'],
      scenario_id: 'Шторм.json',
    });
    await storeChat('imported-name', { character_name: 'Дракон', lorebook_ids: ['Гавань.json'] });
    const diagnosticsOf = async (chatId: string) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/generation/chat-reply-preview',
        payload: { chatId, draftUserMessage: 'Где елка?' },
      });
      expect(response.statusCode, response.body).toBe(200);

      return ChatReplyPromptPreviewResponseSchema.parse(response.json()).diagnostics;
    };

    const lostLinks = await diagnosticsOf('lost-links');
    const importedName = await diagnosticsOf('imported-name');

    expect(lostLinks.missingReferences).toEqual({
      characterId: 'Удалена.json',
      lorebookIds: ['Битая.json', 'Удалённая.json'],
      scenarioId: 'Шторм.json',
    });
    expect(importedName.missingReferences).toEqual({ characterId: null, lorebookIds: [], scenarioId: null });
    for (const { systemPromptText } of [lostLinks, importedName]) {
      expect(systemPromptText).toContain('World context:\nLorebook «Гавань»:\n- (ёлка): Ёлка стоит у причала.');
    }
  });
});
