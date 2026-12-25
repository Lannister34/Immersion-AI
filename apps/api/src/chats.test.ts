import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  BranchChatResponseSchema,
  ChatListResponseSchema,
  ChatMessageMutationResponseSchema,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  ImportChatResponseSchema,
  UpdateChatGenerationSettingsResponseSchema,
  UpdateChatTitleResponseSchema,
} from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { FileChatRepository } from './modules/chats/index.js';
import { createKeyedSerialQueue } from './platform/concurrency/keyed-serial-queue.js';
import { createCapturingLogger } from './test-support/capturing-logger.js';
import { snapshotDataRoot } from './test-support/data-root-snapshot.js';
import { readStoredChatFile } from './test-support/stored-chat-file.js';
import type { StoredUserSettingsFixture } from './test-support/stored-user-settings-fixture-schema.js';
import { createTemporaryProject } from './test-support/temporary-project.js';
import { createTestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

const testUserSettings: StoredUserSettingsFixture = {
  activePresetId: 'default',
  modelPresetMap: {
    'smoke-model': 'smoke-model-preset',
  },
  samplerPresets: [
    {
      context_trim_strategy: 'trim_middle',
      id: 'default',
      max_context_length: 8192,
      max_length: 640,
      min_p: 0.03,
      name: 'Default',
      presence_penalty: 0.15,
      rep_pen: 1.08,
      rep_pen_range: 1024,
      temperature: 0.72,
      top_k: 42,
      top_p: 0.91,
    },
    {
      context_trim_strategy: 'trim_start',
      id: 'smoke-model-preset',
      max_context_length: 12288,
      max_length: 777,
      min_p: 0.04,
      name: 'Smoke Model',
      presence_penalty: 0.2,
      rep_pen: 1.11,
      rep_pen_range: 512,
      temperature: 0.44,
      top_k: 7,
      top_p: 0.82,
    },
  ],
  systemPromptTemplate: 'Reply as {{char}} and do not speak for {{user}}.',
  userName: '\u0422\u0435\u0441\u0442\u0435\u0440',
  userPersona: 'Rewrite tester.',
};

describe('chat routes', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api().settings.write(testUserSettings);
  });

  async function writeGenericChatFile(chatId: string, lines: string[]) {
    const chatsDirectory = path.join(api().dataRoot, 'chats', '_no_character_');
    await fs.mkdir(chatsDirectory, { recursive: true });
    await fs.writeFile(path.join(chatsDirectory, `${chatId}.jsonl`), `${lines.join('\n')}\n`, 'utf8');
  }

  it('creates a generic chat and exposes it through list and session routes', async () => {
    const { app } = api();
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Проверка MVP',
      },
    });
    const createPayload = CreateChatResponseSchema.parse(createResponse.json());

    expect(createResponse.statusCode).toBe(201);
    expect(createPayload.chat.title).toBe('Проверка MVP');
    expect(createPayload.chat.messageCount).toBe(0);

    const filePath = path.join(api().dataRoot, 'chats', '_no_character_', `${createPayload.chat.id}.jsonl`);
    const storedChat = await readStoredChatFile(filePath);

    expect(storedChat.messages).toEqual([]);
    expect(storedChat.header).toMatchObject({
      chat_metadata: {
        title: 'Проверка MVP',
        createdAt: createPayload.chat.createdAt,
        updatedAt: createPayload.chat.updatedAt,
      },
      character_name: '',
      generation_settings: {
        sampler_preset_id: null,
        system_prompt: null,
      },
      user_name: '\u0422\u0435\u0441\u0442\u0435\u0440',
    });

    const listResponse = await app.inject({
      method: 'GET',
      url: '/api/chats',
    });
    const listPayload = ChatListResponseSchema.parse(listResponse.json());

    expect(listResponse.statusCode).toBe(200);
    expect(listPayload.items).toHaveLength(1);
    expect(listPayload.items[0]).toMatchObject({
      id: createPayload.chat.id,
      title: 'Проверка MVP',
      messageCount: 0,
      lastMessagePreview: null,
      characterName: null,
    });

    const sessionResponse = await app.inject({
      method: 'GET',
      url: `/api/chats/${createPayload.chat.id}`,
    });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(sessionResponse.statusCode).toBe(200);
    expect(sessionPayload.chat.id).toBe(createPayload.chat.id);
    expect(sessionPayload.userName).toBe('\u0422\u0435\u0441\u0442\u0435\u0440');
    expect(sessionPayload.generationSettings).toMatchObject({
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: null,
    });
    expect(sessionPayload.messages).toEqual([]);
  });

  it('updates and persists chat-owned generation settings', async () => {
    const { app } = api();
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Generation settings',
      },
    });
    const createPayload = CreateChatResponseSchema.parse(createResponse.json());
    const updateResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${createPayload.chat.id}/generation-settings`,
      payload: {
        additionalInstructions: null,
        samplerPresetId: 'smoke-model-preset',
        systemPrompt: 'You are concise. Reply to {{user}}.',
        sampling: {
          contextTrimStrategy: 'trim_start',
          maxContextLength: 4096,
          maxTokens: 321,
          minP: 0.05,
          presencePenalty: 0.25,
          repeatPenalty: 1.12,
          repeatPenaltyRange: 256,
          temperature: 0.33,
          topK: 12,
          topP: 0.77,
        },
      },
    });
    const updatePayload = UpdateChatGenerationSettingsResponseSchema.parse(updateResponse.json());

    expect(updateResponse.statusCode).toBe(200);
    expect(updatePayload.generationSettings).toEqual({
      additionalInstructions: null,
      samplerPresetId: 'smoke-model-preset',
      systemPrompt: 'You are concise. Reply to {{user}}.',
      systemPromptOrigin: null,
      sampling: {
        contextTrimStrategy: 'trim_start',
        maxContextLength: 4096,
        maxTokens: 321,
        minP: 0.05,
        presencePenalty: 0.25,
        repeatPenalty: 1.12,
        repeatPenaltyRange: 256,
        temperature: 0.33,
        topK: 12,
        topP: 0.77,
      },
    });

    const sessionResponse = await app.inject({
      method: 'GET',
      url: `/api/chats/${createPayload.chat.id}`,
    });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(sessionPayload.generationSettings).toEqual(updatePayload.generationSettings);

    const filePath = path.join(api().dataRoot, 'chats', '_no_character_', `${createPayload.chat.id}.jsonl`);
    const { header } = await readStoredChatFile(filePath);

    expect(header.generation_settings).toMatchObject({
      sampler_preset_id: 'smoke-model-preset',
      system_prompt: 'You are concise. Reply to {{user}}.',
      sampling: {
        context_trim_strategy: 'trim_start',
        max_context_length: 4096,
        max_length: 321,
        min_p: 0.05,
        presence_penalty: 0.25,
        rep_pen: 1.12,
        rep_pen_range: 256,
        temperature: 0.33,
        top_k: 12,
        top_p: 0.77,
      },
    });
  });

  it('rejects a chat topP above 1 with 400 validation_error', async () => {
    const { app } = api();
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Invalid generation settings',
      },
    });
    const createPayload = CreateChatResponseSchema.parse(createResponse.json());
    const before = await snapshotDataRoot(api().dataRoot);
    const updateResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${createPayload.chat.id}/generation-settings`,
      payload: {
        additionalInstructions: null,
        samplerPresetId: null,
        systemPrompt: null,
        sampling: {
          contextTrimStrategy: null,
          maxContextLength: null,
          maxTokens: null,
          minP: null,
          presencePenalty: null,
          repeatPenalty: null,
          repeatPenaltyRange: null,
          temperature: null,
          topK: null,
          topP: 5,
        },
      },
    });

    expect(updateResponse.statusCode).toBe(400);
    expect(updateResponse.json()).toMatchObject({
      code: 'validation_error',
    });
    expect(await snapshotDataRoot(api().dataRoot)).toEqual(before);
  });

  it('returns 400 when chat generation settings reference an unknown sampler preset', async () => {
    const { app } = api();
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Unknown preset',
      },
    });
    const createPayload = CreateChatResponseSchema.parse(createResponse.json());
    const updateResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${createPayload.chat.id}/generation-settings`,
      payload: {
        additionalInstructions: null,
        samplerPresetId: 'missing-preset',
        systemPrompt: null,
        sampling: {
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
        },
      },
    });

    expect(updateResponse.statusCode).toBe(400);
    expect(updateResponse.json()).toMatchObject({
      code: 'invalid_chat_generation_settings',
    });
  });

  it('does not mutate persisted chat generation settings when update references an unknown preset', async () => {
    const { app } = api();
    const createResponse = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Preserve valid generation settings',
      },
    });
    const createPayload = CreateChatResponseSchema.parse(createResponse.json());
    const validPayload = {
      additionalInstructions: null,
      samplerPresetId: 'smoke-model-preset',
      systemPrompt: 'Keep this prompt.',
      systemPromptOrigin: null,
      sampling: {
        contextTrimStrategy: 'trim_start',
        maxContextLength: 4096,
        maxTokens: 321,
        minP: 0.05,
        presencePenalty: 0.25,
        repeatPenalty: 1.12,
        repeatPenaltyRange: 256,
        temperature: 0.33,
        topK: 12,
        topP: 0.77,
      },
    };
    const validUpdateResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${createPayload.chat.id}/generation-settings`,
      payload: validPayload,
    });

    expect(validUpdateResponse.statusCode).toBe(200);

    const invalidUpdateResponse = await app.inject({
      method: 'PUT',
      url: `/api/chats/${createPayload.chat.id}/generation-settings`,
      payload: {
        ...validPayload,
        samplerPresetId: 'missing-preset',
        systemPrompt: 'Do not persist this prompt.',
      },
    });

    expect(invalidUpdateResponse.statusCode).toBe(400);
    expect(invalidUpdateResponse.json()).toMatchObject({
      code: 'invalid_chat_generation_settings',
    });

    const sessionResponse = await app.inject({
      method: 'GET',
      url: `/api/chats/${createPayload.chat.id}`,
    });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(sessionPayload.generationSettings).toEqual(validPayload);
  });

  it('parses existing legacy generic chat files and sorts summaries by latest activity', async () => {
    await writeGenericChatFile('older-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Старый чат',
          updatedAt: '2026-01-01T00:01:00.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({
        is_user: false,
        mes: 'Старый ответ',
        send_date: '2026-01-01T00:01:00.000Z',
      }),
    ]);
    await writeGenericChatFile('legacy-session', [
      JSON.stringify({
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({
        is_user: true,
        mes: 'Первое сообщение',
        send_date: '2026-01-02T00:00:00.000Z',
      }),
      JSON.stringify({
        is_user: false,
        mes: 'Системная заметка',
        send_date: '2026-01-02T00:01:00.000Z',
        extra: {
          type: 'system',
        },
      }),
      JSON.stringify({
        is_user: false,
        mes: 'Ответ модели',
        send_date: '2026-01-02T00:02:00.000Z',
      }),
    ]);

    const { app } = api();
    const listResponse = await app.inject({
      method: 'GET',
      url: '/api/chats',
    });
    const listPayload = ChatListResponseSchema.parse(listResponse.json());

    expect(listResponse.statusCode).toBe(200);
    expect(listPayload.items.map((item) => item.id)).toEqual(['legacy-session', 'older-chat']);
    expect(listPayload.items[0]).toMatchObject({
      title: 'Первое сообщение',
      lastMessagePreview: 'Ответ модели',
      messageCount: 3,
      updatedAt: '2026-01-02T00:02:00.000Z',
      characterName: null,
    });

    const sessionResponse = await app.inject({
      method: 'GET',
      url: '/api/chats/legacy-session',
    });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(sessionResponse.statusCode).toBe(200);
    expect(sessionPayload.messages.map((message) => message.role)).toEqual(['user', 'system', 'assistant']);
    expect(sessionPayload.messages.map((message) => message.content)).toEqual([
      'Первое сообщение',
      'Системная заметка',
      'Ответ модели',
    ]);
    expect(sessionPayload.chat.title).toBe('Первое сообщение');
    expect(sessionPayload.generationSettings).toMatchObject({
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: null,
    });
  });

  it.each([
    ['a null line', 'null'],
    ['an array line', '[]'],
    ['a number line', '123'],
    ['a string line', '"строка"'],
    ['a line that is not JSON', 'не JSON'],
    ['a second header', JSON.stringify({ chat_metadata: { title: 'Второй заголовок' } })],
  ])('answers chat_file_malformed for a chat file with %s, leaves it out of the list and still deletes it', async (_, line) => {
    await writeGenericChatFile('healthy-session', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Живой чат',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);
    await writeGenericChatFile('broken-session', [
      JSON.stringify({
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:01.000Z' }),
      line,
    ]);

    const { app, logs } = api();
    const listResponse = await app.inject({
      method: 'GET',
      url: '/api/chats',
    });
    const listPayload = ChatListResponseSchema.parse(listResponse.json());
    const sessionResponse = await app.inject({
      method: 'GET',
      url: '/api/chats/broken-session',
    });
    const deleteResponse = await app.inject({
      method: 'DELETE',
      url: '/api/chats/broken-session',
    });

    expect(listResponse.statusCode).toBe(200);
    expect(listPayload.items.map((item) => item.id)).toEqual(['healthy-session']);
    expect(logs.lines).toContainEqual(expect.objectContaining({ chatId: 'broken-session', level: 'warn' }));
    expect(sessionResponse.statusCode).toBe(500);
    expect(sessionResponse.json()).toEqual({
      code: 'chat_file_malformed',
      message: 'Файл чата повреждён и не читается.',
    });
    expect(logs.lines).toContainEqual(
      expect.objectContaining({ code: 'chat_file_malformed', level: 'error', statusCode: 500 }),
    );
    expect(deleteResponse.statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/chats/broken-session' })).statusCode).toBe(404);
  });

  it('lists the other chats when one file name is not a chat id', async () => {
    const chatLines = [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Чат',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:01.000Z' }),
    ];
    await writeGenericChatFile('valid-chat', chatLines);
    await writeGenericChatFile('old chat', chatLines);

    const { app, logs } = api();
    const firstResponse = await app.inject({ method: 'GET', url: '/api/chats' });
    const secondResponse = await app.inject({ method: 'GET', url: '/api/chats' });

    expect(firstResponse.statusCode).toBe(200);
    expect(ChatListResponseSchema.parse(firstResponse.json()).items.map((item) => item.id)).toEqual(['valid-chat']);
    expect(secondResponse.statusCode).toBe(200);
    expect(ChatListResponseSchema.parse(secondResponse.json()).items.map((item) => item.id)).toEqual(['valid-chat']);
    expect(logs.lines.filter((line) => line.level === 'warn' && line.fileName === 'old chat.jsonl')).toHaveLength(1);
  });

  describe('stored generation settings beyond the transport contract', () => {
    const overLimitText = 'Ж'.repeat(20_001);

    function storedHeader(generationSettings: unknown, extra: Record<string, unknown> = {}): string {
      return JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Старые настройки',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        generation_settings: generationSettings,
        user_name: 'Тестер',
        character_name: '',
        ...extra,
      });
    }

    const firstMessage = JSON.stringify({ is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:01.000Z' });

    function chatFilePath(chatId: string): string {
      return path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);
    }

    async function listedChatIds(): Promise<string[]> {
      const response = await api().app.inject({ method: 'GET', url: '/api/chats' });
      expect(response.statusCode).toBe(200);
      return ChatListResponseSchema.parse(response.json())
        .items.map((item) => item.id)
        .sort();
    }

    it('opens a chat whose stored system prompt exceeds the edit limit', async () => {
      await writeGenericChatFile('long-prompt', [
        storedHeader({ additional_instructions: overLimitText, system_prompt: overLimitText }),
        firstMessage,
      ]);
      await writeGenericChatFile('healthy', [storedHeader(null), firstMessage]);
      const { app } = api();

      const sessionResponse = await app.inject({ method: 'GET', url: '/api/chats/long-prompt' });

      expect(sessionResponse.statusCode).toBe(200);
      expect(GetChatSessionResponseSchema.parse(sessionResponse.json()).generationSettings).toMatchObject({
        additionalInstructions: overLimitText,
        systemPrompt: overLimitText,
      });
      expect(await listedChatIds()).toEqual(['healthy', 'long-prompt']);

      const renameResponse = await app.inject({
        method: 'PATCH',
        url: '/api/chats/long-prompt/title',
        payload: { title: 'Переименованный' },
      });

      expect(renameResponse.statusCode).toBe(200);
      expect((await readStoredChatFile(chatFilePath('long-prompt'))).header.generation_settings).toMatchObject({
        additional_instructions: overLimitText,
        system_prompt: overLimitText,
      });
    });

    it.each([
      ['an empty stored sampler_preset_id', { sampler_preset_id: '', system_prompt: 'Коротко.' }],
      [
        'out-of-range stored sampling overrides',
        {
          sampling: { max_context_length: -1, temperature: 'тепло', top_k: -1, top_p: 5 },
          system_prompt: 'Коротко.',
        },
      ],
    ])('opens a chat with %s', async (_name, generationSettings) => {
      await writeGenericChatFile('degraded', [storedHeader(generationSettings), firstMessage]);
      await writeGenericChatFile('healthy', [storedHeader(null), firstMessage]);

      const response = await api().app.inject({ method: 'GET', url: '/api/chats/degraded' });

      expect(response.statusCode).toBe(200);
      expect(GetChatSessionResponseSchema.parse(response.json()).generationSettings).toEqual({
        additionalInstructions: null,
        samplerPresetId: null,
        sampling: {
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
        },
        systemPrompt: 'Коротко.',
        systemPromptOrigin: null,
      });
      expect(await listedChatIds()).toEqual(['degraded', 'healthy']);
    });

    it.each([
      ['a string', 'сломано'],
      ['an array', [{ system_prompt: 'Коротко.' }]],
    ])('opens a chat whose stored generation_settings is %s with the defaults', async (_name, generationSettings) => {
      await writeGenericChatFile('not-an-object', [storedHeader(generationSettings), firstMessage]);

      const response = await api().app.inject({ method: 'GET', url: '/api/chats/not-an-object' });

      expect(response.statusCode).toBe(200);
      expect(GetChatSessionResponseSchema.parse(response.json()).generationSettings).toMatchObject({
        samplerPresetId: null,
        systemPrompt: null,
      });
      expect(await listedChatIds()).toEqual(['not-an-object']);
    });

    it.each([
      'additionalInstructions',
      'systemPrompt',
    ])('still rejects an over-long system prompt in PUT generation settings: %s', async (field) => {
      await writeGenericChatFile('long-prompt', [storedHeader({ system_prompt: overLimitText }), firstMessage]);
      const session = GetChatSessionResponseSchema.parse(
        (await api().app.inject({ method: 'GET', url: '/api/chats/long-prompt' })).json(),
      );
      const before = await snapshotDataRoot(api().dataRoot);

      const atLimitResponse = await api().app.inject({
        method: 'PUT',
        url: '/api/chats/long-prompt/generation-settings',
        payload: { ...session.generationSettings, systemPrompt: 'Коротко.', [field]: 'Ж'.repeat(20_000) },
      });
      expect(atLimitResponse.statusCode).toBe(200);
      const afterAtLimit = await snapshotDataRoot(api().dataRoot);

      const response = await api().app.inject({
        method: 'PUT',
        url: '/api/chats/long-prompt/generation-settings',
        payload: { ...session.generationSettings, systemPrompt: 'Коротко.', [field]: overLimitText },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'validation_error' });
      expect(await snapshotDataRoot(api().dataRoot)).toEqual(afterAtLimit);
      expect(afterAtLimit).not.toEqual(before);
    });

    it('keeps an unknown generation_settings key after a message append', async () => {
      const providerUrl = 'http://127.0.0.1:6021';
      await api().settings.write({
        ...testUserSettings,
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { model: 'test-model', url: providerUrl } },
      });
      api().http.on('POST', `${providerUrl}/v1/chat/completions`, () =>
        Response.json({ choices: [{ message: { content: 'Ответ.' } }] }),
      );
      await writeGenericChatFile('future-chat', [
        storedHeader({
          future_flag: { режим: 'новый' },
          sampler_preset_id: '',
          sampling: { mirostat: 2, temperature: 0.5, top_k: 'много' },
          system_prompt: 'Коротко.',
        }),
        firstMessage,
      ]);

      const reply = await api().app.inject({
        method: 'POST',
        url: '/api/generation/chat-reply',
        payload: { chatId: 'future-chat', message: 'Как дела?' },
      });

      expect(reply.statusCode).toBe(200);
      const stored = await readStoredChatFile(chatFilePath('future-chat'));
      expect(stored.messages.map((message) => message.mes)).toEqual(['Привет', 'Как дела?', 'Ответ.']);
      expect(stored.header.generation_settings).toMatchObject({
        future_flag: { режим: 'новый' },
        sampler_preset_id: null,
        sampling: { mirostat: 2, temperature: 0.5, top_k: null },
        system_prompt: 'Коротко.',
      });
    });

    it('imports a chat whose stored generation settings are malformed with its title and lorebooks', async () => {
      const content = [
        storedHeader(
          { sampler_preset_id: '', sampling: { top_k: -1 }, system_prompt: 'Коротко.' },
          { lorebook_ids: ['мир.json'] },
        ),
        firstMessage,
      ].join('\n');

      const response = await api().app.inject({
        method: 'POST',
        url: '/api/chats/import',
        payload: { contentBase64: Buffer.from(content, 'utf8').toString('base64') },
      });

      expect(response.statusCode).toBe(201);
      const imported = ImportChatResponseSchema.parse(response.json());
      expect(imported.skippedLines).toBe(0);
      expect(imported.chat.title).toBe('Старые настройки');
      const session = GetChatSessionResponseSchema.parse(
        (await api().app.inject({ method: 'GET', url: `/api/chats/${imported.chat.id}` })).json(),
      );
      expect(session.lorebookIds).toEqual(['мир.json']);
      expect(session.generationSettings).toMatchObject({
        samplerPresetId: null,
        sampling: { topK: null },
        systemPrompt: 'Коротко.',
      });
    });
  });

  it('creates a chat bound to a character and seeds its first message', async () => {
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Aria.json'),
      JSON.stringify({
        name: 'Ария',
        description: 'Скульптор',
        first_message: 'Привет, ты в студии впервые?',
      }),
      'utf8',
    );

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Aria.json' },
    });
    const payload = CreateChatResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.chat.characterId).toBe('Aria.json');
    expect(payload.chat.characterName).toBe('Ария');
    expect(payload.chat.title).toBe('Чат с Ария');
    expect(payload.chat.characterAvatarUrl).toBe('/api/characters/Aria.json/avatar');
    expect(payload.chat.messageCount).toBe(1);

    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${payload.chat.id}` });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());
    expect(sessionPayload.characterId).toBe('Aria.json');
    expect(sessionPayload.characterName).toBe('Ария');
    expect(sessionPayload.messages).toHaveLength(1);
    expect(sessionPayload.messages[0]).toMatchObject({
      role: 'assistant',
      content: 'Привет, ты в студии впервые?',
    });
  });

  it('seeds a greeting that uses the example messages of the card and the persona of the profile', async () => {
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Aria.json'),
      JSON.stringify({
        name: 'Ария',
        description: 'Скульптор',
        first_message: '{{#if userPersona}}{{user}}: {{userPersona}} {{/if}}{{mesExample}}',
        example_dialogue: '{{char}}: Осторожно, гипс.',
      }),
      'utf8',
    );

    const { app } = api();
    const response = await app.inject({ method: 'POST', url: '/api/chats', payload: { characterId: 'Aria.json' } });
    const { chat } = CreateChatResponseSchema.parse(response.json());
    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${chat.id}` });
    const session = GetChatSessionResponseSchema.parse(sessionResponse.json());

    expect(session.messages.map((message) => message.content)).toEqual([
      'Тестер: Rewrite tester. Ария: Осторожно, гипс.',
    ]);
  });

  it('does not seed the card greeting when a separate scenario is bound', async () => {
    const charactersDir = path.join(api().dataRoot, 'characters');
    const scenariosDir = path.join(api().dataRoot, 'scenarios');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.mkdir(scenariosDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Aria.json'),
      JSON.stringify({
        name: 'Ария',
        description: 'Скульптор',
        first_message: 'Привет, ты в студии впервые?',
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(scenariosDir, 'Пикник.json'),
      JSON.stringify({
        name: 'Пикник',
        concept: 'Встреча в парке',
        content: '{{user}} и {{char}} встречаются в парке.',
      }),
      'utf8',
    );

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Aria.json', scenarioId: 'Пикник.json' },
    });
    const payload = CreateChatResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.chat.messageCount).toBe(0);
  });

  it('seeds the scenario greeting over the card greeting with {{user}} and {{char}} already rendered', async () => {
    const charactersDir = path.join(api().dataRoot, 'characters');
    const scenariosDir = path.join(api().dataRoot, 'scenarios');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.mkdir(scenariosDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Aria.json'),
      JSON.stringify({
        name: 'Ария',
        description: 'Скульптор',
        first_message: 'Привет, ты в студии впервые?',
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(scenariosDir, 'Пикник.json'),
      JSON.stringify({
        name: 'Пикник',
        concept: 'Встреча в парке',
        content: '{{user}} и {{char}} встречаются в парке.',
        firstMessage: '*{{char}} расстилает плед.* Ты всё-таки {{user}}, да?',
      }),
      'utf8',
    );

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Aria.json', scenarioId: 'Пикник.json' },
    });
    const payload = CreateChatResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.chat.messageCount).toBe(1);

    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${payload.chat.id}` });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());
    expect(sessionPayload.messages).toHaveLength(1);
    expect(sessionPayload.messages[0]).toMatchObject({
      role: 'assistant',
      content: '*Ария расстилает плед.* Ты всё-таки Тестер, да?',
    });
  });

  it('seeds the scenario greeting for a scenario-only chat', async () => {
    const scenariosDir = path.join(api().dataRoot, 'scenarios');
    await fs.mkdir(scenariosDir, { recursive: true });
    await fs.writeFile(
      path.join(scenariosDir, 'Пикник.json'),
      JSON.stringify({
        name: 'Пикник',
        concept: 'Встреча в парке',
        content: '{{user}} и {{char}} встречаются в парке.',
        firstMessage: 'Ну наконец-то ты здесь!',
      }),
      'utf8',
    );

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { scenarioId: 'Пикник.json' },
    });
    const payload = CreateChatResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.chat.title).toBe('Пикник');
    expect(payload.chat.messageCount).toBe(1);

    const sessionResponse = await app.inject({ method: 'GET', url: `/api/chats/${payload.chat.id}` });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());
    expect(sessionPayload.messages[0]).toMatchObject({
      role: 'assistant',
      content: 'Ну наконец-то ты здесь!',
    });
  });

  it('keeps the avatar URL of a chat bound before the move to JSON cards', async () => {
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(path.join(charactersDir, 'Arina.json'), JSON.stringify({ name: 'Арина' }), 'utf8');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Arina.json', title: 'Чат с Ариной' },
    });
    const payload = CreateChatResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.chat.characterAvatarUrl).toBe('/api/characters/Arina.json/avatar');
    expect(payload.chat.title).toBe('Чат с Ариной');
    expect(payload.chat.messageCount).toBe(0);
  });

  it('returns 404 when creating a chat with an unknown characterId', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'no-such-character' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'character_not_found' });
  });

  it('returns 400 for an invalid create command', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: '',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'validation_error',
    });
  });

  it('returns 400 for an invalid chat id', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/chats/invalid.chat.id',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'validation_error',
    });
  });

  it.each([
    'GET',
    'DELETE',
  ] as const)('answers %s of a chat id too long for its file name with 400 and touches no file', async (method) => {
    const before = await snapshotDataRoot(api().dataRoot);
    const response = await api().app.inject({ method, url: `/api/chats/${'a'.repeat(195)}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
    expect(await snapshotDataRoot(api().dataRoot)).toEqual(before);
  });

  it('GET of a missing chat returns chat_not_found from the table', async () => {
    const { app, logs } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/chats/missing-chat',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'chat_not_found', message: 'Чат не найден.' });
    expect(logs.lines).toContainEqual(
      expect.objectContaining({ code: 'chat_not_found', level: 'info', statusCode: 404 }),
    );
    expect(logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('patches a single message content and returns the refreshed session', async () => {
    await writeGenericChatFile('edit-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Edit route',
          updatedAt: '2026-01-01T00:00:03.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'one', send_date: '2026-01-01T00:00:01.000Z' }),
      JSON.stringify({ is_user: false, mes: 'two', send_date: '2026-01-01T00:00:02.000Z' }),
      JSON.stringify({ is_user: true, mes: 'three', send_date: '2026-01-01T00:00:03.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/edit-route-chat/messages/2',
      payload: { content: 'two-edited' },
    });
    const payload = ChatMessageMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.session.messages.map((message) => message.content)).toEqual(['one', 'two-edited', 'three']);
    expect(payload.session.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('rejects empty content when patching a message', async () => {
    await writeGenericChatFile('edit-empty-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Empty edit',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'kept', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/edit-empty-chat/messages/1',
      payload: { content: '' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
  });

  it('returns 404 when patching a non-existent message index', async () => {
    await writeGenericChatFile('edit-missing-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Missing edit',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'only', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/edit-missing-chat/messages/9',
      payload: { content: 'oops' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_message_not_found' });
  });

  async function writeChatBoundToArina() {
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Arina.json'),
      JSON.stringify({ name: 'Arina', description: 'first', updatedAt: '2026-01-01T00:00:00.000Z' }),
    );
    await fs.writeFile(
      path.join(charactersDir, 'Boris.json'),
      JSON.stringify({ name: 'Boris', description: 'second', updatedAt: '2026-01-01T00:00:00.000Z' }),
    );

    await writeGenericChatFile('bindings-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Chat about Arina',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        character_id: 'Arina.json',
        character_name: 'Arina',
        user_name: 'Тестер',
      }),
      JSON.stringify({ is_user: true, mes: 'hi Arina', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);
  }

  it('switches the chat character via PATCH /bindings and reflects it in the next session read', async () => {
    await writeChatBoundToArina();

    const { app } = api();
    const bindResponse = await app.inject({
      method: 'PATCH',
      url: '/api/chats/bindings-route-chat/bindings',
      payload: { characterId: 'Boris.json' },
    });
    const bindPayload = GetChatSessionResponseSchema.parse(bindResponse.json());

    expect(bindResponse.statusCode).toBe(200);
    expect(bindPayload.characterId).toBe('Boris.json');
    expect(bindPayload.characterName).toBe('Boris');
    expect(bindPayload.chat.characterId).toBe('Boris.json');

    const readResponse = await app.inject({ method: 'GET', url: '/api/chats/bindings-route-chat' });
    const readPayload = GetChatSessionResponseSchema.parse(readResponse.json());
    expect(readPayload.characterId).toBe('Boris.json');
  });

  it('clears the chat character via PATCH /bindings with a null id and keeps it cleared on the next read', async () => {
    await writeChatBoundToArina();

    const { app } = api();
    const clearResponse = await app.inject({
      method: 'PATCH',
      url: '/api/chats/bindings-route-chat/bindings',
      payload: { characterId: null },
    });
    const clearPayload = GetChatSessionResponseSchema.parse(clearResponse.json());

    expect(clearResponse.statusCode).toBe(200);
    expect(clearPayload.characterId).toBeNull();
    expect(clearPayload.characterName).toBeNull();

    const readResponse = await app.inject({ method: 'GET', url: '/api/chats/bindings-route-chat' });
    expect(GetChatSessionResponseSchema.parse(readResponse.json()).characterId).toBeNull();
  });

  it('PATCH /bindings returns 404 when the new character does not exist', async () => {
    await writeGenericChatFile('bindings-missing-char-chat', [
      JSON.stringify({
        chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z', title: 'x', updatedAt: '2026-01-01T00:00:01.000Z' },
        user_name: 'Тестер',
      }),
      JSON.stringify({ is_user: true, mes: 'hi', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/bindings-missing-char-chat/bindings',
      payload: { characterId: 'never-existed.png' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'character_not_found' });
  });

  it('renames a chat via PATCH /title and surfaces the new title in subsequent reads', async () => {
    await writeGenericChatFile('rename-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Old title',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'hi', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const renameResponse = await app.inject({
      method: 'PATCH',
      url: '/api/chats/rename-route-chat/title',
      payload: { title: '  New title  ' },
    });
    const renamePayload = UpdateChatTitleResponseSchema.parse(renameResponse.json());

    expect(renameResponse.statusCode).toBe(200);
    expect(renamePayload.chat.title).toBe('New title');

    const sessionResponse = await app.inject({ method: 'GET', url: '/api/chats/rename-route-chat' });
    const sessionPayload = GetChatSessionResponseSchema.parse(sessionResponse.json());
    expect(sessionPayload.chat.title).toBe('New title');

    const listResponse = await app.inject({ method: 'GET', url: '/api/chats' });
    const listPayload = ChatListResponseSchema.parse(listResponse.json());
    expect(listPayload.items.find((item) => item.id === 'rename-route-chat')?.title).toBe('New title');
  });

  it('rejects renaming a chat with an empty title', async () => {
    await writeGenericChatFile('rename-empty-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Stays',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'hi', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/rename-empty-chat/title',
      payload: { title: '   ' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
  });

  it('returns 404 when renaming a missing chat', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/chats/never-was-chat/title',
      payload: { title: 'New' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_not_found' });
  });

  it('truncates messages from the chosen index via DELETE', async () => {
    await writeGenericChatFile('truncate-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Truncate route',
          updatedAt: '2026-01-01T00:00:04.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'keep-1', send_date: '2026-01-01T00:00:01.000Z' }),
      JSON.stringify({ is_user: false, mes: 'keep-2', send_date: '2026-01-01T00:00:02.000Z' }),
      JSON.stringify({ is_user: true, mes: 'drop-1', send_date: '2026-01-01T00:00:03.000Z' }),
      JSON.stringify({ is_user: false, mes: 'drop-2', send_date: '2026-01-01T00:00:04.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/chats/truncate-route-chat/messages/3?mode=from-here',
    });
    const payload = ChatMessageMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.session.messages.map((message) => message.content)).toEqual(['keep-1', 'keep-2']);
    expect(payload.session.chat.messageCount).toBe(2);
  });

  it('deletes a single message by default and keeps the rest of the transcript', async () => {
    await writeGenericChatFile('delete-one-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Delete one',
          updatedAt: '2026-01-01T00:00:04.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'first', send_date: '2026-01-01T00:00:01.000Z' }),
      JSON.stringify({ is_user: false, mes: 'drop-me', send_date: '2026-01-01T00:00:02.000Z' }),
      JSON.stringify({ is_user: true, mes: 'third', send_date: '2026-01-01T00:00:03.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/chats/delete-one-chat/messages/2',
    });
    const payload = ChatMessageMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.session.messages.map((message) => message.content)).toEqual(['first', 'third']);
    expect(payload.session.chat.messageCount).toBe(2);

    const reloaded = await app.inject({ method: 'GET', url: '/api/chats/delete-one-chat' });
    expect(GetChatSessionResponseSchema.parse(reloaded.json()).messages.map((message) => message.content)).toEqual([
      'first',
      'third',
    ]);
  });

  it('returns 404 when truncating with an out-of-range index', async () => {
    await writeGenericChatFile('truncate-missing-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Truncate missing',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'only', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/chats/truncate-missing-chat/messages/9',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_message_not_found' });
  });

  it('branches a chat from the chosen message and returns the new summary', async () => {
    await writeGenericChatFile('branch-source-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Branch source',
          updatedAt: '2026-01-01T00:00:04.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'shared-1', send_date: '2026-01-01T00:00:01.000Z' }),
      JSON.stringify({ is_user: false, mes: 'shared-2', send_date: '2026-01-01T00:00:02.000Z' }),
      JSON.stringify({ is_user: true, mes: 'shared-3', send_date: '2026-01-01T00:00:03.000Z' }),
      JSON.stringify({ is_user: false, mes: 'tail', send_date: '2026-01-01T00:00:04.000Z' }),
    ]);

    const { app } = api();
    const branchResponse = await app.inject({
      method: 'POST',
      url: '/api/chats/branch-source-chat/branch',
      payload: { throughMessageIndex: 3 },
    });
    const branchPayload = BranchChatResponseSchema.parse(branchResponse.json());

    expect(branchResponse.statusCode).toBe(201);
    expect(branchPayload.chat.title).toBe('Branch source (ветка)');
    expect(branchPayload.chat.id).not.toBe('branch-source-chat');
    expect(branchPayload.chat.messageCount).toBe(3);

    const sourceResponse = await app.inject({
      method: 'GET',
      url: '/api/chats/branch-source-chat',
    });
    const sourcePayload = GetChatSessionResponseSchema.parse(sourceResponse.json());
    expect(sourcePayload.messages.map((message) => message.content)).toEqual([
      'shared-1',
      'shared-2',
      'shared-3',
      'tail',
    ]);
    expect(sourcePayload.chat.title).toBe('Branch source');

    const forkResponse = await app.inject({
      method: 'GET',
      url: `/api/chats/${branchPayload.chat.id}`,
    });
    const forkPayload = GetChatSessionResponseSchema.parse(forkResponse.json());
    expect(forkPayload.messages.map((message) => message.content)).toEqual(['shared-1', 'shared-2', 'shared-3']);
    expect(forkPayload.userName).toBe('Тестер');
  });

  it('honours a custom title when branching', async () => {
    await writeGenericChatFile('branch-titled-source', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Original',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'one', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const branchResponse = await app.inject({
      method: 'POST',
      url: '/api/chats/branch-titled-source/branch',
      payload: { throughMessageIndex: 1, title: 'Альтернативный путь' },
    });
    const branchPayload = BranchChatResponseSchema.parse(branchResponse.json());

    expect(branchResponse.statusCode).toBe(201);
    expect(branchPayload.chat.title).toBe('Альтернативный путь');
  });

  it('returns 404 when branching from a missing chat', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/never-existed/branch',
      payload: { throughMessageIndex: 1 },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_not_found' });
  });

  it('returns 404 when branching with an out-of-range index', async () => {
    await writeGenericChatFile('branch-range-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Range',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'only', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/branch-range-chat/branch',
      payload: { throughMessageIndex: 99 },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_message_not_found' });
  });

  it('deletes a chat and removes it from the list', async () => {
    await writeGenericChatFile('delete-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Delete route',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'bye', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const deleteResponse = await app.inject({
      method: 'DELETE',
      url: '/api/chats/delete-route-chat',
    });

    expect(deleteResponse.statusCode).toBe(204);
    expect(deleteResponse.body).toBe('');

    const sessionResponse = await app.inject({
      method: 'GET',
      url: '/api/chats/delete-route-chat',
    });
    expect(sessionResponse.statusCode).toBe(404);

    const listResponse = await app.inject({
      method: 'GET',
      url: '/api/chats',
    });
    const listPayload = ChatListResponseSchema.parse(listResponse.json());
    expect(listPayload.items.find((item) => item.id === 'delete-route-chat')).toBeUndefined();
  });

  it('exports a chat as JSONL with an attachment header derived from the title', async () => {
    await writeGenericChatFile('export-route-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Сказка о драконе',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
        user_name: 'Тестер',
        character_name: '',
      }),
      JSON.stringify({ is_user: true, mes: 'one', send_date: '2026-01-01T00:00:01.000Z' }),
    ]);

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/chats/export-route-chat/export',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/x-ndjson');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['content-disposition']).toContain('filename*=UTF-8');
    expect(response.body.trim().split('\n')).toHaveLength(2);
    expect(response.body).toContain('chat_metadata');
    expect(response.body).toContain('"mes":"one"');
  });

  it('exports a chat through the repository', async () => {
    const storedBody = '{"chat_metadata":{"title":"Из репозитория"}}\n';
    class ElsewhereStoredChats extends FileChatRepository {
      override async readChatExport(chatId: string) {
        return chatId === 'stored-elsewhere' ? { body: storedBody, title: 'Из репозитория' } : null;
      }
    }
    const chatRepository = new ElsewhereStoredChats({
      chatsDirectory: path.join(os.tmpdir(), 'immersion-chats-never-read'),
      logger: createCapturingLogger().logger,
      writeQueue: createKeyedSerialQueue(),
    });
    const { app } = await createTestApi({ overrides: { chatRepository } });

    const response = await app.inject({ method: 'GET', url: '/api/chats/stored-elsewhere/export' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(storedBody);
    expect(response.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('Из_репозитория.jsonl')}`,
    );
  });

  it('stamps a created and a renamed chat from the app clock', async () => {
    const testApi = await createTestApi({ clock: { start: new Date('2026-10-20T08:00:00.000Z'), stepMs: 0 } });
    const created = await testApi.app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Часы' } });
    const { chat } = CreateChatResponseSchema.parse(created.json());
    testApi.clock.advance(60_000);

    const renamed = await testApi.app.inject({
      method: 'PATCH',
      url: `/api/chats/${chat.id}/title`,
      payload: { title: 'Часы на башне' },
    });

    expect(chat).toMatchObject({ createdAt: '2026-10-20T08:00:00.000Z', updatedAt: '2026-10-20T08:00:00.000Z' });
    expect(UpdateChatTitleResponseSchema.parse(renamed.json()).chat).toMatchObject({
      createdAt: '2026-10-20T08:00:00.000Z',
      title: 'Часы на башне',
      updatedAt: '2026-10-20T08:01:00.000Z',
    });
  });

  it('returns 404 when exporting a missing chat', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/chats/never-existed/export',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_not_found' });
  });

  it('returns 404 when deleting a missing chat', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/chats/never-existed',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_not_found' });
  });

  describe('deleting a chat with images', () => {
    async function writeChatWithImage(
      chatId: string,
      chatsDirectory = path.join(api().dataRoot, 'chats', '_no_character_'),
    ) {
      const lines = [
        JSON.stringify({
          chat_metadata: {
            createdAt: '2026-01-01T00:00:00.000Z',
            title: 'Картинки',
            updatedAt: '2026-01-01T00:00:01.000Z',
          },
          user_name: 'Тестер',
          character_name: '',
        }),
        JSON.stringify({
          extra: { attachments: [{ file: 'фото.png', mime: 'image/png' }] },
          is_user: true,
          mes: 'Смотри',
          send_date: '2026-01-01T00:00:01.000Z',
        }),
      ];
      await fs.mkdir(chatsDirectory, { recursive: true });
      await fs.writeFile(path.join(chatsDirectory, `${chatId}.jsonl`), `${lines.join('\n')}\n`, 'utf8');
      const attachmentsDirectory = path.join(chatsDirectory, `${chatId}.files`);
      await fs.mkdir(attachmentsDirectory);
      await fs.writeFile(path.join(attachmentsDirectory, 'фото.png'), 'image');
    }

    function deleteChatRoute(chatId: string, app = api().app) {
      return app.inject({ method: 'DELETE', url: `/api/chats/${chatId}` });
    }

    it('answers 404 on a second delete of the same chat', async () => {
      await writeChatWithImage('twice-deleted');

      expect((await deleteChatRoute('twice-deleted')).statusCode).toBe(204);
      const second = await deleteChatRoute('twice-deleted');

      expect(second.statusCode).toBe(404);
      expect(second.json()).toMatchObject({ code: 'chat_not_found' });
      expect(await fs.readdir(path.join(api().dataRoot, 'chats', '_no_character_'))).toEqual([]);
    });

    it('deletes a chat whose id is at the length limit', async () => {
      const longestChatId = 'a'.repeat(194);
      await writeChatWithImage(longestChatId);

      expect((await deleteChatRoute(longestChatId)).statusCode).toBe(204);
      expect(await fs.readdir(path.join(api().dataRoot, 'chats', '_no_character_'))).toEqual([]);
    });

    it('keeps the whole chat and answers a retryable 503 while its image folder stays held open on Windows', async () => {
      const project = await createTemporaryProject('empty');
      onTestFinished(() => project.remove());
      const chatsDirectory = path.join(project.dataRoot, 'chats', '_no_character_');
      const chatRepository = new FileChatRepository({
        chatsDirectory,
        logger: createCapturingLogger().logger,
        fileRenames: { platform: 'win32', rename: (from, to) => fs.rename(from, to) },
        writeQueue: createKeyedSerialQueue(),
      });
      const { app, logs } = await createTestApi({ overrides: { chatRepository } });
      await writeChatWithImage('locked-images', chatsDirectory);
      const before = await snapshotDataRoot(chatsDirectory);
      const realRename = fs.rename;
      const lockedRename = vi
        .spyOn(fs, 'rename')
        .mockImplementation(async (oldPath, newPath) =>
          path.basename(String(oldPath)) === 'locked-images.files'
            ? Promise.reject(Object.assign(new Error('EBUSY: rename'), { code: 'EBUSY' }))
            : realRename(oldPath, newPath),
        );

      const refused = await deleteChatRoute('locked-images', app);

      expect(refused.statusCode).toBe(503);
      expect(refused.json()).toEqual({
        code: 'chat_attachments_busy',
        message: 'Не удалось удалить чат: папка с изображениями занята другой программой. Закройте её и повторите.',
      });
      expect(logs.lines).toContainEqual(
        expect.objectContaining({ code: 'chat_attachments_busy', level: 'error', statusCode: 503 }),
      );
      expect(await snapshotDataRoot(chatsDirectory)).toEqual(before);
      const session = await app.inject({ method: 'GET', url: '/api/chats/locked-images' });
      expect(session.statusCode).toBe(200);
      const list = ChatListResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/chats' })).json());
      expect(list.items.map((item) => item.id)).toContain('locked-images');

      lockedRename.mockRestore();

      expect((await deleteChatRoute('locked-images', app)).statusCode).toBe(204);
      expect((await deleteChatRoute('locked-images', app)).statusCode).toBe(404);
    });
  });

  it('returns 404 when updating generation settings for an unknown chat', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/chats/missing-chat/generation-settings',
      payload: {
        additionalInstructions: null,
        samplerPresetId: null,
        systemPrompt: null,
        sampling: {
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
        },
      },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'chat_not_found',
    });
  });

  it('round-trips a chat through export and import, keeping settings, lorebooks and reasoning but not the character binding', async () => {
    await writeGenericChatFile('roundtrip-chat', [
      JSON.stringify({
        chat_metadata: {
          createdAt: '2026-01-01T00:00:00.000Z',
          title: 'Экспорт туда и обратно',
          updatedAt: '2026-01-01T00:00:03.000Z',
        },
        user_name: 'Экспортёр',
        character_name: 'Дракон',
      }),
      JSON.stringify({ is_user: true, mes: 'Привет!', send_date: '2026-01-01T00:00:01.000Z' }),
      JSON.stringify({
        extra: { reasoning: 'Путник устал, ответить тепло.', stopped_at_token_limit: true },
        is_user: false,
        mes: 'Здравствуй, путник.',
        send_date: '2026-01-01T00:00:02.000Z',
      }),
      JSON.stringify({
        extra: { type: 'system' },
        is_user: false,
        mes: 'Сцена меняется.',
        send_date: '2026-01-01T00:00:03.000Z',
      }),
    ]);

    const { app } = api();
    const roundtripGenerationSettings = {
      additionalInstructions: 'Не забывай про метель за окном.',
      samplerPresetId: 'smoke-model-preset',
      sampling: {
        contextTrimStrategy: 'trim_start',
        maxContextLength: 4096,
        maxTokens: 256,
        minP: 0.05,
        presencePenalty: 0.1,
        repeatPenalty: 1.15,
        repeatPenaltyRange: 2048,
        temperature: 0.65,
        topK: 50,
        topP: 0.9,
      },
      systemPrompt: 'Отвечай кратко и строго в образе.',
      systemPromptOrigin: null,
    };
    const roundtripLorebookIds = ['world-one.json', 'world-two.json'];

    const settingsResponse = await app.inject({
      method: 'PUT',
      url: '/api/chats/roundtrip-chat/generation-settings',
      payload: roundtripGenerationSettings,
    });
    expect(settingsResponse.statusCode).toBe(200);

    const lorebooksResponse = await app.inject({
      method: 'PUT',
      url: '/api/chats/roundtrip-chat/lorebooks',
      payload: { lorebookIds: roundtripLorebookIds },
    });
    expect(lorebooksResponse.statusCode).toBe(200);

    const exportResponse = await app.inject({
      method: 'GET',
      url: '/api/chats/roundtrip-chat/export',
    });
    expect(exportResponse.statusCode).toBe(200);

    const importResponse = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: {
        contentBase64: Buffer.from(exportResponse.body, 'utf8').toString('base64'),
      },
    });
    expect(importResponse.statusCode).toBe(201);
    const importPayload = ImportChatResponseSchema.parse(importResponse.json());

    expect(importPayload.importedMessages).toBe(3);
    expect(importPayload.skippedLines).toBe(0);
    expect(importPayload.chat.id).not.toBe('roundtrip-chat');
    expect(importPayload.chat.title).toBe('Экспорт туда и обратно');
    expect(importPayload.chat.characterName).toBe('Дракон');
    expect(importPayload.chat.characterId).toBeNull();

    const sourceSession = GetChatSessionResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/chats/roundtrip-chat' })).json(),
    );
    const importedSession = GetChatSessionResponseSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/chats/${importPayload.chat.id}` })).json(),
    );

    expect(importedSession.userName).toBe('Экспортёр');
    expect(importedSession.messages.map(({ id: _id, ...message }) => message)).toEqual(
      sourceSession.messages.map(({ id: _id, ...message }) => message),
    );
    expect(importedSession.messages[1]).toMatchObject({
      reasoning: 'Путник устал, ответить тепло.',
      stoppedAtTokenLimit: true,
    });
    expect(importedSession.generationSettings).toEqual(roundtripGenerationSettings);
    expect(importedSession.generationSettings).toEqual(sourceSession.generationSettings);
    expect(importedSession.lorebookIds).toEqual(roundtripLorebookIds);
    expect(importedSession.chat.lorebookIds).toEqual(roundtripLorebookIds);
  });

  it('imports a messages-only file without a header', async () => {
    const content = [
      JSON.stringify({ is_user: true, mes: 'Только сообщения', send_date: '2026-02-01T00:00:00.000Z' }),
      '',
      JSON.stringify({ is_user: false, mes: 'Без заголовка', send_date: '2026-02-01T00:00:01.000Z' }),
    ].join('\n');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: {
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
        title: 'Импорт без заголовка',
      },
    });

    expect(response.statusCode).toBe(201);
    const payload = ImportChatResponseSchema.parse(response.json());
    expect(payload.importedMessages).toBe(2);
    expect(payload.skippedLines).toBe(0);
    expect(payload.chat.title).toBe('Импорт без заголовка');
    expect(payload.chat.messageCount).toBe(2);

    const session = GetChatSessionResponseSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/chats/${payload.chat.id}` })).json(),
    );
    expect(session.messages.map((message) => message.content)).toEqual(['Только сообщения', 'Без заголовка']);
    expect(session.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
  });

  it('counts a malformed first line as skipped instead of rejecting the import', async () => {
    const content = [
      'это не заголовок',
      JSON.stringify({ is_user: true, mes: 'Уцелевшее сообщение', send_date: '2026-02-01T00:00:00.000Z' }),
    ].join('\n');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: {
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
      },
    });

    expect(response.statusCode).toBe(201);
    const payload = ImportChatResponseSchema.parse(response.json());
    expect(payload.importedMessages).toBe(1);
    expect(payload.skippedLines).toBe(1);
  });

  it('reports skipped lines when an import contains a null line', async () => {
    const content = [
      JSON.stringify({ chat_metadata: { title: 'С пустой строкой' }, user_name: 'Тестер' }),
      JSON.stringify({ is_user: true, mes: 'Первое', send_date: '2026-02-01T00:00:00.000Z' }),
      'null',
      JSON.stringify({ is_user: false, mes: 'Второе', send_date: '2026-02-01T00:00:01.000Z' }),
    ].join('\r\n');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: { contentBase64: Buffer.from(content, 'utf8').toString('base64') },
    });

    expect(response.statusCode).toBe(201);
    const payload = ImportChatResponseSchema.parse(response.json());
    expect(payload.importedMessages).toBe(2);
    expect(payload.skippedLines).toBe(1);
    expect(payload.chat.title).toBe('С пустой строкой');
  });

  it('imports a chat without binding its stored character and scenario ids or its attachments', async () => {
    const content = [
      JSON.stringify({
        chat_metadata: { title: 'Чужие привязки' },
        character_id: 'дракон.json',
        character_name: 'Дракон',
        scenario_id: 'пещера.json',
        scenario_name: 'Пещера',
        user_name: 'Тестер',
      }),
      JSON.stringify({
        extra: { attachments: [{ file: 'картинка.png', mime: 'image/png' }] },
        is_user: true,
        mes: 'Смотри',
        send_date: '2026-02-01T00:00:00.000Z',
      }),
    ].join('\n');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: { contentBase64: Buffer.from(content, 'utf8').toString('base64') },
    });

    expect(response.statusCode).toBe(201);
    const payload = ImportChatResponseSchema.parse(response.json());
    expect(payload.chat).toMatchObject({
      characterId: null,
      characterName: 'Дракон',
      scenarioId: null,
      scenarioName: 'Пещера',
    });
    const session = GetChatSessionResponseSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/chats/${payload.chat.id}` })).json(),
    );
    expect(session.messages.map(({ attachments, content: text }) => ({ attachments, text }))).toEqual([
      { attachments: [], text: 'Смотри' },
    ]);
  });

  it('rejects an import file without a single valid message', async () => {
    const content = ['это не JSON', '[1, 2, 3]', '"строка"', ''].join('\n');

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: {
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'invalid_chat_file' });
  });

  it('rejects an oversized import file', async () => {
    const oversized = Buffer.alloc(CHAT_IMPORT_MAX_BYTES + 1, 0x61);

    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: {
        contentBase64: oversized.toString('base64'),
      },
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ code: 'chat_file_too_large' });
  });
});
