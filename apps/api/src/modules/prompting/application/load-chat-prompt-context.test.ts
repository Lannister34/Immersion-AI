import type { ChatMessageDto } from '@immersion/contracts/chats';
import type { PromptMissingReferences } from '@immersion/contracts/generation';
import { assembleSystemPrompt } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { type ChatSessionFixtureOptions, chatSessionFixture } from '../../../test-support/chat-session-fixture.js';
import {
  type ChatPromptContext,
  type LoadChatPromptContextDependencies,
  loadChatPromptContext,
} from './load-chat-prompt-context.js';
import type { PromptCharacterRecord, PromptLorebookRecord, PromptScenarioRecord } from './prompting-ports.js';

interface PromptLibrary {
  readonly characters?: Readonly<Record<string, PromptCharacterRecord>>;
  readonly lorebooks?: Readonly<Record<string, PromptLorebookRecord>>;
  readonly scenarios?: Readonly<Record<string, PromptScenarioRecord>>;
}

const ARIA: PromptCharacterRecord = {
  description: 'Молодая скульпторша.',
  exampleDialogue: '',
  name: 'Ария',
  personality: 'Тихая.',
  scenario: 'Вечер в мастерской.',
  systemPrompt: '',
};

const PICNIC: PromptScenarioRecord = {
  concept: 'Летний день.',
  content: 'Пикник у реки.',
  name: 'Пикник',
};

function inMemoryReaders(library: PromptLibrary): LoadChatPromptContextDependencies {
  return {
    characters: { findCharacter: (id) => Promise.resolve(library.characters?.[id] ?? null) },
    lorebooks: { findLorebook: (id) => Promise.resolve(library.lorebooks?.[id] ?? null) },
    scenarios: { findScenario: (id) => Promise.resolve(library.scenarios?.[id] ?? null) },
  };
}

function userMessage(index: number, content: string): ChatMessageDto {
  return {
    attachments: [],
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    id: `message-${index}`,
    reasoning: null,
    stoppedAtTokenLimit: false,
    role: 'user',
  };
}

function worldContextOf({ triggeredLorebooks }: ChatPromptContext): string | null {
  return assembleSystemPrompt({
    additionalInstructions: null,
    chatSystemPrompt: null,
    lorebooks: triggeredLorebooks,
    profile: { responseLanguage: 'none', systemPromptTemplate: '', userPersona: '' },
    subject: { mode: 'plain' },
    userName: 'Вера',
  }).text;
}

describe('loadChatPromptContext', () => {
  it('prefers the linked scenario over the scenario on the character card', async () => {
    const readers = inMemoryReaders({ characters: { 'Aria.json': ARIA }, scenarios: { 'Пикник.json': PICNIC } });

    const context = await loadChatPromptContext(
      chatSessionFixture({ characterId: 'Aria.json', scenarioId: 'Пикник.json' }),
      readers,
    );

    expect(context.subject).toEqual({
      character: {
        description: 'Молодая скульпторша.',
        mesExample: null,
        name: 'Ария',
        personality: 'Тихая.',
        systemPrompt: null,
      },
      mode: 'character',
      scene: 'Пикник у реки.',
    });
  });

  it('activates a lorebook entry whose key appears in the lookback window', async () => {
    const readers = inMemoryReaders({
      lorebooks: {
        'Мир.json': {
          entries: [
            { content: 'Старый дракон спит под горой.', enabled: true, keys: ['Дракон'], priority: 1 },
            { content: 'Маяк погас сто лет назад.', enabled: true, keys: ['маяк'], priority: 5 },
          ],
          name: 'Мир',
        },
      },
    });
    const messages = [
      userMessage(0, 'Расскажи про маяк.'),
      ...Array.from({ length: 15 }, (_, index) => userMessage(index + 1, 'Идём дальше.')),
      userMessage(16, 'А что там с ДРАКОНОМ?'),
    ];

    const context = await loadChatPromptContext(chatSessionFixture({ lorebookIds: ['Мир.json'], messages }), readers);

    expect(worldContextOf(context)).toBe('World context:\nLorebook «Мир»:\n- (Дракон): Старый дракон спит под горой.');
  });

  it('renders one section per bound lorebook in the order of the chat, each ordered by priority', async () => {
    const readers = inMemoryReaders({
      lorebooks: {
        'Гавань.json': {
          entries: [
            { content: '  Маяк погас.\n', enabled: true, keys: ['маяк', ' ', ' Огонь '], priority: -5 },
            { content: 'Первый равный.', enabled: true, keys: ['МАЯК'], priority: 0 },
            { content: 'Второй равный.', enabled: true, keys: ['ая'], priority: 0 },
            { content: ' \n ', enabled: true, keys: ['маяк'], priority: 50 },
            { content: 'Выключено.', enabled: false, keys: ['маяк'], priority: 50 },
            { content: 'Без ключей.', enabled: true, keys: [' '], priority: 50 },
          ],
          name: 'Гавань',
        },
        'Другая гавань.json': {
          entries: [{ content: 'Смотритель спит.', enabled: true, keys: ['маяк'], priority: 100 }],
          name: 'Гавань',
        },
        'Тихая.json': {
          entries: [{ content: 'Не упомянута.', enabled: true, keys: ['дракон'], priority: 100 }],
          name: 'Тихая',
        },
      },
    });

    const context = await loadChatPromptContext(
      chatSessionFixture({
        lorebookIds: ['Гавань.json', 'Тихая.json', 'Другая гавань.json', 'Гавань.json'],
        messages: [userMessage(0, 'Где маяк?')],
      }),
      readers,
    );

    const harbour =
      'Lorebook «Гавань»:\n- (МАЯК): Первый равный.\n- (ая): Второй равный.\n- (маяк,  ,  Огонь ): Маяк погас.';
    expect(worldContextOf(context)).toBe(
      ['World context:\n', harbour, '\n\nLorebook «Гавань»:\n- (маяк): Смотритель спит.\n\n', harbour].join(''),
    );
  });

  it('ignores a bound lorebook that no longer exists', async () => {
    const readers = inMemoryReaders({
      lorebooks: {
        'Мир.json': {
          entries: [{ content: 'Маяк погас сто лет назад.', enabled: true, keys: ['маяк'], priority: 1 }],
          name: 'Мир',
        },
      },
    });

    const context = await loadChatPromptContext(
      chatSessionFixture({ lorebookIds: ['Удалённый.json', 'Мир.json'], messages: [userMessage(0, 'Где маяк?')] }),
      readers,
    );

    expect(worldContextOf(context)).toBe('World context:\nLorebook «Мир»:\n- (маяк): Маяк погас сто лет назад.');
  });

  it('builds a scenario-only context', async () => {
    const readers = inMemoryReaders({ scenarios: { 'Пикник.json': PICNIC } });

    const context = await loadChatPromptContext(chatSessionFixture({ scenarioId: 'Пикник.json' }), readers);

    expect(context).toEqual({
      missingReferences: { characterId: null, lorebookIds: [], scenarioId: null },
      subject: { concept: 'Летний день.', mode: 'scenario', name: 'Пикник', scene: 'Пикник у реки.' },
      triggeredLorebooks: [],
    });
  });

  it('names each bound record the library cannot give, once', async () => {
    const readers = inMemoryReaders({
      characters: { 'Aria.json': ARIA },
      lorebooks: { 'Мир.json': { entries: [], name: 'Мир' } },
      scenarios: { 'Пикник.json': PICNIC },
    });
    const missingReferencesOf = async (session: ChatSessionFixtureOptions): Promise<PromptMissingReferences> =>
      (await loadChatPromptContext(chatSessionFixture(session), readers)).missingReferences;

    expect(
      await missingReferencesOf({
        characterId: 'Нет.json',
        characterName: 'Ингрид',
        lorebookIds: ['Б.json', 'Мир.json', 'А.json', 'Б.json'],
        scenarioId: 'Шторм.json',
      }),
    ).toEqual({ characterId: 'Нет.json', lorebookIds: ['Б.json', 'А.json'], scenarioId: 'Шторм.json' });
    expect(
      await missingReferencesOf({ characterId: 'Aria.json', lorebookIds: ['Мир.json'], scenarioId: 'Пикник.json' }),
    ).toEqual({ characterId: null, lorebookIds: [], scenarioId: null });
  });

  it('a character or a scenario known only by its stored name is not a missing record', async () => {
    const context = await loadChatPromptContext(
      chatSessionFixture({ characterName: 'Дракон', scenarioName: 'Пикник' }),
      inMemoryReaders({}),
    );

    expect(context.missingReferences).toEqual({ characterId: null, lorebookIds: [], scenarioId: null });
  });
});
