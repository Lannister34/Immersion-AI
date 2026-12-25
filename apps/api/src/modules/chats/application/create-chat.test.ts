import { describe, expect, it } from 'vitest';

import { createManualClock } from '../../../test-support/manual-clock.js';
import type { ChatSummaryRecord, CreateGenericChatInput } from '../domain/chat-records.js';
import type { ChatRepository } from './chat-repository.js';
import type { ChatCharacterRecord, ChatLibraryPromptRecord, ChatScenarioRecord } from './chats-ports.js';
import { type CreateChatDependencies, createChat } from './create-chat.js';

const NOW = '2026-10-20T08:00:00.000Z';

const ARIA: ChatCharacterRecord = {
  description: 'Гончар из приморского города.',
  exampleDialogue: '{{char}}: Глина не любит спешки.',
  firstMessage: 'Здравствуй, {{user}}! Меня зовут {{char}}.',
  id: 'aria.json',
  name: 'Ария',
  personality: 'Спокойная.',
  scenario: 'Мастерская у моря.',
};

const GAME_MASTER: ChatLibraryPromptRecord = {
  id: 'Ведущий.json',
  keepWorldNotes: false,
  name: 'Ведущий',
  revision: '0123456789abcdef',
  text: 'Ты ведёшь игру для {{user}}.',
};

const NOTE_KEEPER: ChatLibraryPromptRecord = {
  id: 'Летописец.json',
  keepWorldNotes: true,
  name: 'Летописец',
  revision: 'fedcba9876543210',
  text: 'Ты ведёшь игру и помнишь мир.',
};

const HARBOR: ChatScenarioRecord = {
  content: 'Порт в тумане.',
  firstMessage: '',
  id: 'harbor.json',
  name: 'Гавань',
};

class RecordingChatRepository implements Pick<ChatRepository, 'createGenericChat'> {
  readonly created: CreateGenericChatInput[] = [];

  createGenericChat(input: CreateGenericChatInput): Promise<ChatSummaryRecord> {
    this.created.push(input);
    const lastSeed = input.seedMessages?.at(-1);

    return Promise.resolve({
      characterId: input.characterId ?? null,
      characterName: input.characterName ?? null,
      createdAt: input.createdAt,
      id: input.id,
      lastMessagePreview: lastSeed?.content ?? null,
      lorebookIds: input.lorebookIds ?? [],
      messageCount: input.seedMessages?.length ?? 0,
      scenarioId: input.scenarioId ?? null,
      scenarioName: input.scenarioName ?? null,
      title: input.title,
      updatedAt: lastSeed?.createdAt ?? input.createdAt,
    });
  }
}

function inMemoryDependencies(chatRepository: RecordingChatRepository): CreateChatDependencies {
  return {
    characters: {
      getCharacter: (characterId) =>
        characterId === ARIA.id ? Promise.resolve(ARIA) : Promise.reject(new Error(`No character ${characterId}`)),
    },
    chatRepository,
    clock: createManualClock({ start: new Date(NOW), stepMs: 0 }),
    libraryPrompts: {
      getLibraryPrompt: (promptId) => {
        const prompt = [GAME_MASTER, NOTE_KEEPER].find((candidate) => candidate.id === promptId);
        return prompt ? Promise.resolve(prompt) : Promise.reject(new Error(`No prompt ${promptId}`));
      },
    },
    profile: {
      getProfileUserName: () => 'Алексей',
      getSettingsOverview: () => ({ profile: { userPersona: 'Смотритель маяка.' } }),
    },
    scenarios: {
      getScenario: (scenarioId): Promise<ChatScenarioRecord> =>
        scenarioId === HARBOR.id ? Promise.resolve(HARBOR) : Promise.reject(new Error(`No scenario ${scenarioId}`)),
    },
  };
}

describe('createChat', () => {
  it('takes the greeting from the bound character', async () => {
    const chatRepository = new RecordingChatRepository();

    const { chat } = await createChat({ characterId: ARIA.id }, inMemoryDependencies(chatRepository));

    expect(chatRepository.created[0]?.seedMessages).toEqual([
      { content: 'Здравствуй, Алексей! Меня зовут Ария.', createdAt: NOW, role: 'assistant' },
    ]);
    expect(chat).toMatchObject({
      characterId: ARIA.id,
      characterName: 'Ария',
      lastMessagePreview: 'Здравствуй, Алексей! Меня зовут Ария.',
      messageCount: 1,
      title: 'Чат с Ария',
    });
  });

  it('greets with the example messages of the card and the persona of the profile', async () => {
    const chatRepository = new RecordingChatRepository();
    const dependencies: CreateChatDependencies = {
      ...inMemoryDependencies(chatRepository),
      characters: {
        getCharacter: () =>
          Promise.resolve({
            ...ARIA,
            firstMessage: '{{user}} — {{userPersona}}\n{{char}} говорит так:\n{{mesExample}}',
          }),
      },
    };

    await createChat({ characterId: ARIA.id }, dependencies);

    expect(chatRepository.created[0]?.seedMessages).toEqual([
      {
        content: 'Алексей — Смотритель маяка.\nАрия говорит так:\nАрия: Глина не любит спешки.',
        createdAt: NOW,
        role: 'assistant',
      },
    ]);
  });

  it('defaults the title', async () => {
    const chatRepository = new RecordingChatRepository();
    const dependencies = inMemoryDependencies(chatRepository);

    const untitled = await createChat({}, dependencies);
    const blank = await createChat({ title: '   ' }, dependencies);

    expect([untitled.chat.title, blank.chat.title]).toEqual(['Новый чат', 'Новый чат']);
    expect(chatRepository.created.map((input) => input.seedMessages)).toEqual([[], []]);
  });

  it('stamps createdAt and updatedAt from the injected clock', async () => {
    const chatRepository = new RecordingChatRepository();

    const { chat } = await createChat({ title: 'Сказка' }, inMemoryDependencies(chatRepository));

    expect(chatRepository.created[0]).toMatchObject({ createdAt: NOW, userName: 'Алексей' });
    expect(chat).toMatchObject({ createdAt: NOW, updatedAt: NOW });
  });

  it('copies a library prompt into a new chat with its origin, named after the prompt', async () => {
    const chatRepository = new RecordingChatRepository();

    const { chat } = await createChat({ systemPromptId: GAME_MASTER.id }, inMemoryDependencies(chatRepository));

    expect(chatRepository.created[0]?.generationSettings).toMatchObject({
      systemPrompt: GAME_MASTER.text,
      systemPromptOrigin: {
        baselineRevision: GAME_MASTER.revision,
        baselineText: GAME_MASTER.text,
        promptId: GAME_MASTER.id,
      },
    });
    expect(chat).toMatchObject({ characterId: null, scenarioId: null, title: 'Ведущий' });
  });

  it('turns world notes on for a chat started from a prompt that keeps them, and leaves them off otherwise', async () => {
    const chatRepository = new RecordingChatRepository();
    const dependencies = inMemoryDependencies(chatRepository);

    await createChat({ systemPromptId: NOTE_KEEPER.id }, dependencies);
    await createChat({ systemPromptId: GAME_MASTER.id }, dependencies);
    await createChat({}, dependencies);

    expect(chatRepository.created.map((input) => input.worldNotes?.enabled)).toEqual([true, false, false]);
    expect(chatRepository.created[0]?.worldNotes).toMatchObject({ revision: 0, text: '', pinned: '' });
  });

  it('keeps a title given beside a library prompt', async () => {
    const chatRepository = new RecordingChatRepository();

    const { chat } = await createChat(
      { systemPromptId: GAME_MASTER.id, title: 'Остров' },
      inMemoryDependencies(chatRepository),
    );

    expect(chat.title).toBe('Остров');
  });

  it('names a chat after its scenario or character rather than the library prompt beside them', async () => {
    const chatRepository = new RecordingChatRepository();
    const dependencies = inMemoryDependencies(chatRepository);

    const withScenario = await createChat({ scenarioId: HARBOR.id, systemPromptId: GAME_MASTER.id }, dependencies);
    const withCharacter = await createChat({ characterId: ARIA.id, systemPromptId: GAME_MASTER.id }, dependencies);
    const withBoth = await createChat(
      { characterId: ARIA.id, scenarioId: HARBOR.id, systemPromptId: GAME_MASTER.id },
      dependencies,
    );

    expect([withScenario.chat.title, withCharacter.chat.title, withBoth.chat.title]).toEqual([
      'Гавань',
      'Чат с Ария',
      'Гавань',
    ]);
    expect(chatRepository.created.map((input) => input.generationSettings?.systemPromptOrigin?.promptId)).toEqual([
      GAME_MASTER.id,
      GAME_MASTER.id,
      GAME_MASTER.id,
    ]);
  });

  it('creates nothing when the library prompt cannot be read', async () => {
    const chatRepository = new RecordingChatRepository();

    await expect(
      createChat({ systemPromptId: 'Пропавший.json' }, inMemoryDependencies(chatRepository)),
    ).rejects.toThrow('No prompt');
    expect(chatRepository.created).toEqual([]);
  });

  it('starts a chat without a library prompt in the constructor mode', async () => {
    const chatRepository = new RecordingChatRepository();

    await createChat({}, inMemoryDependencies(chatRepository));

    expect(chatRepository.created[0]?.generationSettings).toMatchObject({
      systemPrompt: null,
      systemPromptOrigin: null,
    });
  });
});
