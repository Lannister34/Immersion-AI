import { describe, expect, it } from 'vitest';

import { type ChatSessionFixtureOptions, chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import type { PromptCharacterRecord, PromptScenarioRecord } from './application/prompting-ports.js';
import { createPromptingModule } from './prompting-module.js';

const CARD: PromptCharacterRecord = {
  description: 'Смотрительница маяка, подруга {{user}}.',
  exampleDialogue: '{{char}}: Осторожно, {{user}}!',
  name: 'Лиара',
  personality: '{{char}} упряма.',
  scenario: 'Шторм у маяка.',
  systemPrompt: '',
};

const CARD_WITH_PROMPT: PromptCharacterRecord = {
  ...CARD,
  systemPrompt: 'Ты — {{char}}, собеседница {{user}}. {{description}}',
};

const BARE_CARD: PromptCharacterRecord = {
  description: '',
  exampleDialogue: '',
  name: 'Тень',
  personality: '',
  scenario: '',
  systemPrompt: '',
};

const PICNIC: PromptScenarioRecord = {
  concept: 'Летний день.',
  content: '{{user}} встречает друзей у реки, место встречи — {{char}}.',
  name: 'Пикник',
};

const CONCEPT_ONLY: PromptScenarioRecord = { concept: 'Туман над причалом.', content: '  ', name: 'Причал' };

const EMPTY_SCENARIO: PromptScenarioRecord = { concept: '', content: '', name: 'Пустота' };

const CUSTOM_TEMPLATE =
  'Веди игру за {{char}} против {{user}}.\nПерсона: {{userPersona}}\nОписание: {{description}}\nХарактер: {{personality}}\nСцена: {{scenario}}\nПримеры: {{mesExample}}';

const PERSONA = 'Вера — археолог.';

const CHAT_KINDS = {
  'a card': { characterId: 'Лиара.json', characterName: 'Лиара' },
  'a card and a scenario': {
    characterId: 'Лиара.json',
    characterName: 'Лиара',
    scenarioId: 'Пикник.json',
    scenarioName: 'Пикник',
  },
  'a card with a system prompt': { characterId: 'Промпт.json', characterName: 'Лиара' },
  'a card with an empty description and a scenario': {
    characterId: 'Тень.json',
    characterName: 'Тень',
    scenarioId: 'Пикник.json',
    scenarioName: 'Пикник',
  },
  'a deleted card': { characterId: 'Удалена.json', characterName: 'Ингрид' },
  'a deleted card and a scenario': {
    characterId: 'Удалена.json',
    characterName: 'Ингрид',
    scenarioId: 'Пикник.json',
    scenarioName: 'Пикник',
  },
  'a deleted scenario': { scenarioId: 'Удалён.json', scenarioName: 'Удалён' },
  'a scenario': { scenarioId: 'Пикник.json', scenarioName: 'Пикник' },
  'a scenario with an empty scene': { scenarioId: 'Причал.json', scenarioName: 'Причал' },
  'a scenario with no text': { scenarioId: 'Пустота.json', scenarioName: 'Пустота' },
  'an imported character name': { characterName: 'Дракон' },
  'no bindings': {},
} satisfies Record<string, ChatSessionFixtureOptions>;

type ChatKind = keyof typeof CHAT_KINDS;

interface PromptOptions {
  readonly additionalInstructions?: string;
  readonly chatPrompt?: string;
  readonly persona?: string;
  readonly responseLanguage?: 'en' | 'none' | 'ru';
  readonly template?: string;
}

const LIBRARY = {
  characters: { 'Лиара.json': CARD, 'Промпт.json': CARD_WITH_PROMPT, 'Тень.json': BARE_CARD } as Record<
    string,
    PromptCharacterRecord
  >,
  scenarios: { 'Пикник.json': PICNIC, 'Причал.json': CONCEPT_ONLY, 'Пустота.json': EMPTY_SCENARIO } as Record<
    string,
    PromptScenarioRecord
  >,
};

async function systemPromptOf(
  kind: ChatKind,
  { additionalInstructions, chatPrompt, persona = PERSONA, responseLanguage = 'ru', template = '' }: PromptOptions = {},
): Promise<string | null> {
  const settings = settingsOverviewFixture({
    profile: { responseLanguage, systemPromptTemplate: template, userPersona: persona },
  });
  const prompting = createPromptingModule({
    characters: { findCharacter: (id) => Promise.resolve(LIBRARY.characters[id] ?? null) },
    lorebooks: { findLorebook: () => Promise.resolve(null) },
    scenarios: { findScenario: (id) => Promise.resolve(LIBRARY.scenarios[id] ?? null) },
    settings: { getSettingsOverview: () => settings },
  });
  const session = chatSessionFixture({
    ...CHAT_KINDS[kind],
    additionalInstructions: additionalInstructions ?? null,
    systemPrompt: chatPrompt ?? null,
    userName: 'Вера',
  });
  const context = await prompting.loadChatPromptContext(session);
  const plan = await prompting.resolveChatReplyGenerationPlan({
    ...context,
    providerContextSize: null,
    providerModelName: null,
    session,
    settings: {
      ...settings,
      sampler: { ...settings.sampler, activePresetId: 'default', presets: [samplerPresetFixture({ id: 'default' })] },
    },
  });

  return plan.prompt.diagnostics.systemPromptText;
}

const ANSWER_IN_RUSSIAN = 'Answer in Russian unless the user explicitly asks for another language.';
const ANSWER_IN_ENGLISH = 'Answer in English unless the user explicitly asks for another language.';
const ANSWER_LIKE_THE_USER = 'Reply in the same language as the user.';

const NARRATOR =
  'You are the narrator of an immersive role-play with Вера. Voice every character the scene needs and never speak or act for Вера.';

const RENDERED_CUSTOM_TEMPLATE: Record<Exclude<ChatKind, 'a card with a system prompt'>, string> = {
  'a card':
    'Веди игру за Лиара против Вера.\nПерсона: Вера — археолог.\nОписание: Смотрительница маяка, подруга Вера.\nХарактер: Лиара упряма.\nСцена: Шторм у маяка.\nПримеры: Лиара: Осторожно, Вера!',
  'a card and a scenario':
    'Веди игру за Лиара против Вера.\nПерсона: Вера — археолог.\nОписание: Смотрительница маяка, подруга Вера.\nХарактер: Лиара упряма.\nСцена: Вера встречает друзей у реки, место встречи — Лиара.\nПримеры: Лиара: Осторожно, Вера!',
  'a card with an empty description and a scenario':
    'Веди игру за Тень против Вера.\nПерсона: Вера — археолог.\nОписание: \nХарактер: \nСцена: Вера встречает друзей у реки, место встречи — Тень.\nПримеры:',
  'a deleted card':
    'Веди игру за Ингрид против Вера.\nПерсона: Вера — археолог.\nОписание: \nХарактер: \nСцена: \nПримеры:',
  'a deleted card and a scenario':
    'Веди игру за Ингрид против Вера.\nПерсона: Вера — археолог.\nОписание: \nХарактер: \nСцена: Вера встречает друзей у реки, место встречи — Ингрид.\nПримеры:',
  'a deleted scenario': 'Веди игру за  против Вера.\nПерсона: \nОписание: \nХарактер: \nСцена: \nПримеры:',
  'a scenario':
    'Веди игру за Пикник против Вера.\nПерсона: Вера — археолог.\nОписание: Летний день.\nХарактер: \nСцена: Вера встречает друзей у реки, место встречи — Пикник.\nПримеры:',
  'a scenario with an empty scene':
    'Веди игру за Причал против Вера.\nПерсона: Вера — археолог.\nОписание: Туман над причалом.\nХарактер: \nСцена: Туман над причалом.\nПримеры:',
  'a scenario with no text':
    'Веди игру за Пустота против Вера.\nПерсона: Вера — археолог.\nОписание: \nХарактер: \nСцена: \nПримеры:',
  'an imported character name':
    'Веди игру за Дракон против Вера.\nПерсона: Вера — археолог.\nОписание: \nХарактер: \nСцена: \nПримеры:',
  'no bindings': 'Веди игру за  против Вера.\nПерсона: \nОписание: \nХарактер: \nСцена: \nПримеры:',
};

const PLAIN_KINDS = ['a deleted scenario', 'no bindings'] as const satisfies readonly ChatKind[];

const ROLE_PLAY_KINDS = [
  'a card',
  'a card and a scenario',
  'a card with an empty description and a scenario',
  'a deleted card',
  'a deleted card and a scenario',
  'a scenario',
  'a scenario with an empty scene',
  'a scenario with no text',
  'an imported character name',
] as const satisfies readonly ChatKind[];

describe('the source of the system prompt', () => {
  it.each(ROLE_PLAY_KINDS)('the profile template applies to a chat with %s', async (kind) => {
    const rendered = RENDERED_CUSTOM_TEMPLATE[kind];

    expect(await systemPromptOf(kind, { template: CUSTOM_TEMPLATE })).toBe(`${rendered}\n\n${ANSWER_IN_RUSSIAN}`);
    expect(await systemPromptOf(kind, { responseLanguage: 'none', template: CUSTOM_TEMPLATE })).toBe(
      `${rendered}\n\n${ANSWER_LIKE_THE_USER}`,
    );
  });

  it.each(
    PLAIN_KINDS,
  )('neither the profile template nor the response language applies to a chat with %s', async (kind) => {
    expect(await systemPromptOf(kind, { template: CUSTOM_TEMPLATE })).toBeNull();
    expect(await systemPromptOf(kind, { responseLanguage: 'none', template: CUSTOM_TEMPLATE })).toBeNull();
    expect(await systemPromptOf(kind, { additionalInstructions: 'Коротко.', template: CUSTOM_TEMPLATE })).toBe(
      'Коротко.',
    );
  });

  it.each([
    ...ROLE_PLAY_KINDS,
    ...PLAIN_KINDS,
  ])('the prompt written in the chat is the whole system prompt of a chat with %s', async (kind) => {
    const overridden = {
      additionalInstructions: 'Коротко.',
      chatPrompt: CUSTOM_TEMPLATE,
      template: 'Другой шаблон.',
    };

    expect(await systemPromptOf(kind, overridden)).toBe(RENDERED_CUSTOM_TEMPLATE[kind]);
    expect(await systemPromptOf(kind, { ...overridden, responseLanguage: 'none' })).toBe(
      RENDERED_CUSTOM_TEMPLATE[kind],
    );
    expect(await systemPromptOf(kind, { ...overridden, chatPrompt: '' })).toBeNull();
  });

  it("the card's own prompt wins over the profile template", async () => {
    expect(await systemPromptOf('a card with a system prompt', { template: CUSTOM_TEMPLATE })).toBe(
      `Ты — Лиара, собеседница Вера. Смотрительница маяка, подруга Вера.\n\n${ANSWER_IN_RUSSIAN}`,
    );
  });
});

describe('the built-in system prompt', () => {
  it.each([
    ['ru', ANSWER_IN_RUSSIAN],
    ['en', ANSWER_IN_ENGLISH],
    ['none', ANSWER_LIKE_THE_USER],
  ] as const)('a character chat names one language rule only: %s', async (responseLanguage, languageRule) => {
    expect(await systemPromptOf('a card', { responseLanguage })).toBe(
      [
        'You are Лиара, a character in an immersive role-play with Вера.',
        'Смотрительница маяка, подруга Вера.',
        'Лиара упряма.',
        'Шторм у маяка.',
        'Вера — археолог.',
        'Example dialogue:\nЛиара: Осторожно, Вера!',
        'Stay fully in character as Лиара. Reply in first person and never refer to yourself as an AI or assistant.',
        languageRule,
      ].join('\n\n'),
    );
  });

  it.each([
    ['ru', ANSWER_IN_RUSSIAN],
    ['en', ANSWER_IN_ENGLISH],
    ['none', ANSWER_LIKE_THE_USER],
  ] as const)('a scenario-only chat is narrated and carries its scene once: %s', async (responseLanguage, languageRule) => {
    expect(await systemPromptOf('a scenario', { responseLanguage })).toBe(
      [NARRATOR, PERSONA, 'Вера встречает друзей у реки, место встречи — Пикник.', languageRule].join('\n\n'),
    );
  });

  it('a scenario without a scene is narrated from its concept, once', async () => {
    expect(await systemPromptOf('a scenario with an empty scene')).toBe(
      [NARRATOR, PERSONA, 'Туман над причалом.', ANSWER_IN_RUSSIAN].join('\n\n'),
    );
  });

  it('a missing persona or scene leaves no empty section', async () => {
    expect(await systemPromptOf('a scenario', { persona: '' })).toBe(
      [NARRATOR, 'Вера встречает друзей у реки, место встречи — Пикник.', ANSWER_IN_RUSSIAN].join('\n\n'),
    );
    expect(await systemPromptOf('a scenario with no text', { persona: '' })).toBe(
      [NARRATOR, ANSWER_IN_RUSSIAN].join('\n\n'),
    );
  });

  it.each([
    ['a deleted card', 'Ингрид', []],
    ['a deleted card and a scenario', 'Ингрид', ['Вера встречает друзей у реки, место встречи — Ингрид.']],
    ['an imported character name', 'Дракон', []],
  ] as const)('a chat with %s keeps playing the stored character', async (kind, name, scene) => {
    expect(await systemPromptOf(kind)).toBe(
      [
        `You are ${name}, a character in an immersive role-play with Вера.`,
        ...scene,
        PERSONA,
        `Stay fully in character as ${name}. Reply in first person and never refer to yourself as an AI or assistant.`,
        ANSWER_IN_RUSSIAN,
      ].join('\n\n'),
    );
  });

  it.each(PLAIN_KINDS)('a chat with %s has none', async (kind) => {
    expect(await systemPromptOf(kind)).toBeNull();
  });
});
