import fs from 'node:fs/promises';
import path from 'node:path';

import { CharacterDetailResponseSchema } from '@immersion/contracts/characters';
import {
  ChatListResponseSchema,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
} from '@immersion/contracts/chats';
import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import {
  LibraryPromptDetailResponseSchema,
  LibraryPromptListResponseSchema,
} from '@immersion/contracts/prompt-library';
import { ScenarioDetailResponseSchema } from '@immersion/contracts/scenarios';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildCharacterCardPng } from './test-support/character-card-png.js';
import { chatGenerationSettingsFixture } from './test-support/chat-generation-settings-fixture.js';
import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { useTestApi } from './test-support/use-test-api.js';
import { waitForWorldNotesUpdate } from './test-support/world-notes-updates.js';

const PROVIDER_URL = 'http://127.0.0.1:6017';
const SECRET = 'тайна-владельца';
const MALFORMED = `Добро пожаловать. {{#if user}}${SECRET}`;

const UNCLOSED = `блок {{#if …}} не закрыт — добавьте {{/if}}. Место ошибки: «${MALFORMED}».`;

const FIELD = {
  cardFirstMessage: `Ошибка в поле «Первая фраза» карточки персонажа: ${UNCLOSED}`,
  cardSystemPrompt: `Ошибка в поле «System Prompt» карточки персонажа: ${UNCLOSED}`,
  chatPrompt: `Ошибка в поле «Итоговый промпт» этого чата: ${UNCLOSED}`,
  libraryText: `Ошибка в поле «Текст промпта» в библиотеке: ${UNCLOSED}`,
  profilePrompt: `Ошибка в поле «System Prompt» в настройках: ${UNCLOSED}`,
  scenarioFirstMessage: `Ошибка в поле «Первая фраза» сценария: ${UNCLOSED}`,
};

const CHARACTER = {
  description: 'Хранительница архива',
  exampleDialogue: '',
  firstMessage: 'Привет, {{user}}!',
  name: 'Ирма',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: [],
};

const SCENARIO = { concept: '', content: 'Гавань.', firstMessage: 'Туман.', name: 'Гавань', tags: [] };

const PROFILE = {
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
  responseLanguage: 'ru',
  streamingEnabled: true,
  systemPromptTemplate: '',
  thinkingEnabled: true,
  userName: 'Алексей',
  userPersona: '',
};

describe('malformed prompt templates', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
  });

  async function send(method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) {
    const response = await api().app.inject({ method, url, ...(payload ? { payload } : {}) });

    return { body: response.json<unknown>(), status: response.statusCode };
  }

  async function refusal(method: 'POST' | 'PUT', url: string, payload: Record<string, unknown>): Promise<string> {
    const { body, status } = await send(method, url, payload);
    const { code, message } = ApiProblemSchema.parse(body);
    expect({ code, status }).toEqual({ code: 'invalid_prompt_template', status: 422 });

    return message;
  }

  async function storeJson(folder: string, fileName: string, content: Record<string, unknown>): Promise<void> {
    const directory = path.join(api().dataRoot, folder);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, fileName), JSON.stringify(content), 'utf8');
  }

  async function storedFiles(folder: string): Promise<string[]> {
    return fs.readdir(path.join(api().dataRoot, folder)).catch(() => []);
  }

  async function createChat(payload: Record<string, unknown> = {}): Promise<string> {
    const { body, status } = await send('POST', '/api/chats', { title: 'Проверка', ...payload });
    expect(status).toBe(201);

    return CreateChatResponseSchema.parse(body).chat.id;
  }

  async function chatCount(): Promise<number> {
    return ChatListResponseSchema.parse((await send('GET', '/api/chats')).body).items.length;
  }

  async function breakStoredChatPrompt(chatId: string): Promise<void> {
    const file = path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);
    const [header = '', ...messages] = (await fs.readFile(file, 'utf8')).split('\n');
    const stored = JSON.parse(header);
    stored.generation_settings = { ...stored.generation_settings, system_prompt: MALFORMED };
    await fs.writeFile(file, [JSON.stringify(stored), ...messages].join('\n'), 'utf8');
  }

  describe('are refused on save with 422 naming the field', () => {
    it.each([
      ['systemPrompt', FIELD.cardSystemPrompt],
      ['firstMessage', FIELD.cardFirstMessage],
    ])('character %s, created or changed', async (field, message) => {
      expect(await refusal('POST', '/api/characters', { ...CHARACTER, [field]: MALFORMED })).toBe(message);
      expect(await storedFiles('characters')).toEqual([]);

      const created = await send('POST', '/api/characters', CHARACTER);
      const { character } = CharacterDetailResponseSchema.parse(created.body);
      const url = `/api/characters/${encodeURIComponent(character.id)}`;

      expect(await refusal('PUT', url, { ...CHARACTER, name: 'Другая', [field]: MALFORMED })).toBe(message);
      expect(CharacterDetailResponseSchema.parse((await send('GET', url)).body).character).toEqual(character);
    });

    it.each([
      ['system_prompt', FIELD.cardSystemPrompt],
      ['first_mes', FIELD.cardFirstMessage],
    ])('an imported card with a malformed %s, leaving no card and no avatar', async (field, message) => {
      const png = buildCharacterCardPng({
        data: { description: 'Архив', first_mes: 'Привет.', name: 'Ирма', system_prompt: '', [field]: MALFORMED },
        spec: 'chara_card_v2',
        spec_version: '2.0',
      });
      const payload = { contentBase64: png.toString('base64'), fileName: 'irma.png' };

      expect(await refusal('POST', '/api/characters/import', payload)).toBe(message);
      expect(await storedFiles('characters')).toEqual([]);
    });

    it('scenario first message, created or changed', async () => {
      const malformed = { ...SCENARIO, firstMessage: MALFORMED };
      expect(await refusal('POST', '/api/scenarios', malformed)).toBe(FIELD.scenarioFirstMessage);
      expect(await storedFiles('scenarios')).toEqual([]);

      const { scenario } = ScenarioDetailResponseSchema.parse((await send('POST', '/api/scenarios', SCENARIO)).body);
      const url = `/api/scenarios/${encodeURIComponent(scenario.id)}`;

      expect(await refusal('PUT', url, malformed)).toBe(FIELD.scenarioFirstMessage);
      expect(ScenarioDetailResponseSchema.parse((await send('GET', url)).body).scenario).toEqual(scenario);
    });

    it('library prompt text, created or changed', async () => {
      const library = '/api/prompt-library';
      expect(await refusal('POST', library, { name: 'Ведущий', text: MALFORMED })).toBe(FIELD.libraryText);
      expect(await storedFiles('prompts')).toEqual([]);

      const created = await send('POST', library, { name: 'Ведущий', text: 'Веди игру.' });
      const { prompt } = LibraryPromptDetailResponseSchema.parse(created.body);
      const url = `${library}/${encodeURIComponent(prompt.id)}`;

      expect(await refusal('PUT', url, { expectedRevision: prompt.revision, text: MALFORMED })).toBe(FIELD.libraryText);
      expect(LibraryPromptDetailResponseSchema.parse((await send('GET', url)).body).prompt).toEqual(prompt);
    });

    it('library prompt text only after the edit conflict it is based on', async () => {
      const created = await send('POST', '/api/prompt-library', { name: 'Ведущий', text: 'Веди игру.' });
      const { prompt } = LibraryPromptDetailResponseSchema.parse(created.body);
      const answer = await send('PUT', `/api/prompt-library/${encodeURIComponent(prompt.id)}`, {
        expectedRevision: '0000000000000000',
        text: MALFORMED,
      });

      expect(answer.status).toBe(409);
    });

    it('profile system prompt', async () => {
      const before = await api().settings.read();
      const payload = { ...PROFILE, systemPromptTemplate: MALFORMED };

      expect(await refusal('PUT', '/api/settings/profile', payload)).toBe(FIELD.profilePrompt);
      expect(await api().settings.read()).toEqual(before);
      const corrected = { ...PROFILE, systemPromptTemplate: `${MALFORMED}{{/if}}` };
      expect((await send('PUT', '/api/settings/profile', corrected)).status).toBe(200);
    });

    it('the prompt of a chat', async () => {
      const chatId = await createChat();
      const url = `/api/chats/${chatId}/generation-settings`;

      expect(await refusal('PUT', url, chatGenerationSettingsFixture({ systemPrompt: MALFORMED }))).toBe(
        FIELD.chatPrompt,
      );
      const session = GetChatSessionResponseSchema.parse((await send('GET', `/api/chats/${chatId}`)).body);
      expect(session.generationSettings.systemPrompt).toBeNull();
    });
  });

  describe('that are already stored do not block saving other fields', () => {
    it('of a character, until the broken text itself changes', async () => {
      await storeJson('characters', 'Irma.json', { first_message: MALFORMED, name: 'Ирма', system_prompt: MALFORMED });
      const kept = { ...CHARACTER, firstMessage: MALFORMED, name: 'Ирма Вейс', systemPrompt: MALFORMED };

      const saved = await send('PUT', '/api/characters/Irma.json', kept);

      expect(saved.status).toBe(200);
      expect(CharacterDetailResponseSchema.parse(saved.body).character.name).toBe('Ирма Вейс');
      const { id } = CharacterDetailResponseSchema.parse(saved.body).character;
      const url = `/api/characters/${encodeURIComponent(id)}`;
      const retyped = { ...kept, firstMessage: `!${MALFORMED}` };
      expect(await refusal('PUT', url, retyped)).toContain('«Первая фраза» карточки персонажа');
    });

    it('of a scenario', async () => {
      await storeJson('scenarios', 'Port.json', { ...SCENARIO, firstMessage: `${MALFORMED}\r\n` });
      const saved = await send('PUT', '/api/scenarios/Port.json', {
        ...SCENARIO,
        firstMessage: MALFORMED,
        name: 'Порт',
      });

      expect(saved.status).toBe(200);
    });

    it('of a library prompt', async () => {
      await storeJson('prompts', 'Old.json', { name: 'Старый', text: MALFORMED });
      const opened = await send('GET', '/api/prompt-library/Old.json');
      const { prompt } = LibraryPromptDetailResponseSchema.parse(opened.body);
      const renamed = await send('PUT', '/api/prompt-library/Old.json', {
        expectedRevision: prompt.revision,
        name: 'Новый',
        text: prompt.text,
      });

      expect(renamed.status).toBe(200);
    });

    it('of the profile', async () => {
      await api().settings.patch({ systemPromptTemplate: MALFORMED });
      const saved = await send('PUT', '/api/settings/profile', { ...PROFILE, systemPromptTemplate: MALFORMED });

      expect(saved.status).toBe(200);
    });

    it('of a chat', async () => {
      const chatId = await createChat();
      await breakStoredChatPrompt(chatId);
      const saved = await send(
        'PUT',
        `/api/chats/${chatId}/generation-settings`,
        chatGenerationSettingsFixture({ additionalInstructions: 'Короче.', systemPrompt: MALFORMED }),
      );

      expect(saved.status).toBe(200);
    });
  });

  describe('that are already stored answer 422 with the same words when rendered', () => {
    it('in the prompt preview, without writing the text of the prompt to the log', async () => {
      const chatId = await createChat();
      await breakStoredChatPrompt(chatId);

      const url = '/api/generation/chat-reply-preview';
      expect(await refusal('POST', url, { chatId, draftUserMessage: 'Привет' })).toBe(FIELD.chatPrompt);
      expect(JSON.stringify(api().logs.lines)).toContain('Malformed prompt template in chat-system-prompt');
      expect(JSON.stringify(api().logs.lines)).not.toContain(SECRET);
    });

    it.each([
      ['profile', '', FIELD.profilePrompt],
      ['card', MALFORMED, FIELD.cardSystemPrompt],
    ])('in the preview of a chat that uses the prompt of the %s', async (_, cardPrompt, message) => {
      await api().settings.patch({ systemPromptTemplate: MALFORMED });
      await storeJson('characters', 'Irma.json', { name: 'Ирма', system_prompt: cardPrompt });
      const chatId = await createChat({ characterId: 'Irma.json' });

      const url = '/api/generation/chat-reply-preview';
      expect(await refusal('POST', url, { chatId, draftUserMessage: 'Привет' })).toBe(message);
    });

    it('in a reply that is waited for, without writing the text of the prompt to the log', async () => {
      const chatId = await createChat();
      await breakStoredChatPrompt(chatId);

      const url = '/api/generation/chat-reply';
      expect(await refusal('POST', url, { chatId, message: 'Привет' })).toBe(FIELD.chatPrompt);
      expect(JSON.stringify(api().logs.lines)).not.toContain(SECRET);
    });

    it('in a reply job, which keeps the user message and asks no provider', async () => {
      const chatId = await createChat();
      await breakStoredChatPrompt(chatId);

      const started = await send('POST', '/api/generation/chat-reply-jobs', { chatId, message: 'Привет' });
      const { job } = StartChatReplyGenerationJobResponseSchema.parse(started.body);
      const failed = await waitForGenerationJob(api(), job.id, 'failed');

      expect(failed.error).toMatchObject({ code: 'invalid_prompt_template', message: FIELD.chatPrompt });
      const session = GetChatSessionResponseSchema.parse((await send('GET', `/api/chats/${chatId}`)).body);
      expect(session.messages.map(({ content, role }) => ({ content, role }))).toEqual([
        { content: 'Привет', role: 'user' },
      ]);
      expect(JSON.stringify(api().logs.lines)).not.toContain(SECRET);
    });

    it('in a world notes update asked for by the user, without writing the text of the prompt to the log', async () => {
      const chatId = await createChat();
      const notes = await send('PUT', `/api/chats/${chatId}/world-notes/enabled`, { enabled: true });
      expect(notes.status).toBe(200);
      await breakStoredChatPrompt(chatId);

      const refresh = await send('POST', `/api/generation/world-notes/${chatId}/refresh`);
      expect(refresh.status).toBe(202);
      const status = await waitForWorldNotesUpdate(api().modules.generation.worldNotesUpdates, chatId);

      expect(status).toMatchObject({ error: FIELD.chatPrompt, state: 'failed' });
      expect(JSON.stringify(api().logs.lines)).toContain('Malformed prompt template in chat-system-prompt');
      expect(JSON.stringify(api().logs.lines)).not.toContain(SECRET);
    });

    it.each([
      ['character', { characterId: 'Irma.json' }, FIELD.cardFirstMessage],
      ['scenario', { scenarioId: 'Port.json' }, FIELD.scenarioFirstMessage],
      ['library prompt', { systemPromptId: 'Old.json' }, FIELD.libraryText],
    ])('on starting a chat from a %s, which creates no chat', async (_, payload, message) => {
      await storeJson('characters', 'Irma.json', { first_message: MALFORMED, name: 'Ирма' });
      await storeJson('scenarios', 'Port.json', { ...SCENARIO, firstMessage: MALFORMED });
      await storeJson('prompts', 'Old.json', { name: 'Старый', text: MALFORMED });

      expect(await refusal('POST', '/api/chats', payload)).toBe(message);
      expect(await chatCount()).toBe(0);
    });
  });

  it('a malformed block inside a variable value stays plain text', async () => {
    const created = await send('POST', '/api/characters', { ...CHARACTER, description: MALFORMED });
    const { character } = CharacterDetailResponseSchema.parse(created.body);
    const chatId = await createChat({ characterId: character.id });

    const preview = await send('POST', '/api/generation/chat-reply-preview', { chatId, draftUserMessage: 'Привет' });

    expect(preview.status).toBe(200);
    expect(JSON.stringify(preview.body)).toContain(SECRET);
  });

  it('no built-in library prompt is malformed', async () => {
    const { items } = LibraryPromptListResponseSchema.parse((await send('GET', '/api/prompt-library')).body);

    expect(items.length).toBeGreaterThan(0);
    for (const { id } of items) {
      await createChat({ systemPromptId: id });
    }
  });
});
