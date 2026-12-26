import { describe, expect, it } from 'vitest';

import { createDefaultChatGenerationSettings, createDefaultChatWorldNotes } from '../domain/chat-records.js';
import type { ChatCharacterRecord, ChatLibraryPromptRecord, ChatScenarioRecord } from './chats-ports.js';
import { type NewChatPlanInput, planNewChat } from './plan-new-chat.js';

const ARIA: ChatCharacterRecord = {
  description: 'Гончар из приморского города.',
  exampleDialogue: '{{user}}: Можно войти?\n{{char}}: Входи, {{user}} 🌊',
  firstMessage: 'Здравствуй, {{user}}! Меня зовут {{char}}.',
  id: 'aria.json',
  name: 'Ария',
  personality: 'Спокойная.',
  scenario: 'Мастерская у моря.',
};

const HARBOR: ChatScenarioRecord = {
  content: 'Порт в тумане.',
  firstMessage: 'Туман скрывает причал, {{user}}.',
  id: 'harbor.json',
  name: 'Гавань',
};

const NOTE_KEEPER: ChatLibraryPromptRecord = {
  id: 'Летописец.json',
  keepWorldNotes: true,
  name: 'Летописец',
  revision: 'fedcba9876543210',
  text: 'Ты ведёшь игру для {{user}} и помнишь мир.',
};

const BARE_CHAT: NewChatPlanInput = {
  character: null,
  libraryPrompt: null,
  scenario: null,
  titleOverride: null,
  userName: 'Алексей',
  userPersona: 'Смотритель маяка, старый друг {{char}}.',
};

interface PlanCase<Expected> {
  readonly expected: Expected;
  readonly given: Partial<NewChatPlanInput>;
  readonly rule: string;
}

const TITLE_CASES: PlanCase<string>[] = [
  { rule: 'titles a bare chat Новый чат', given: {}, expected: 'Новый чат' },
  {
    rule: 'lets the trimmed title override win over every binding',
    given: { character: ARIA, libraryPrompt: NOTE_KEEPER, scenario: HARBOR, titleOverride: '  Остров ' },
    expected: 'Остров',
  },
  {
    rule: 'ignores a blank title override',
    given: { character: ARIA, titleOverride: ' \n ' },
    expected: 'Чат с Ария',
  },
  {
    rule: 'titles a scenario chat by the scenario name, whatever else is bound',
    given: { character: ARIA, libraryPrompt: NOTE_KEEPER, scenario: HARBOR },
    expected: 'Гавань',
  },
  {
    rule: 'titles a character chat Чат с <name> rather than by the library prompt',
    given: { character: ARIA, libraryPrompt: NOTE_KEEPER },
    expected: 'Чат с Ария',
  },
  {
    rule: 'titles a chat started from a library prompt alone by the prompt name',
    given: { libraryPrompt: NOTE_KEEPER },
    expected: 'Летописец',
  },
];

const GREETING_CASES: PlanCase<string | null>[] = [
  { rule: 'seeds nothing in a bare chat', given: {}, expected: null },
  { rule: 'seeds nothing for a library prompt alone', given: { libraryPrompt: NOTE_KEEPER }, expected: null },
  {
    rule: 'renders the card greeting for the user and the character',
    given: { character: ARIA },
    expected: 'Здравствуй, Алексей! Меня зовут Ария.',
  },
  {
    rule: 'seeds the scenario greeting over the card greeting',
    given: { character: ARIA, scenario: HARBOR },
    expected: 'Туман скрывает причал, Алексей.',
  },
  {
    rule: 'seeds no card greeting when a scenario without a greeting is bound',
    given: { character: ARIA, scenario: { ...HARBOR, firstMessage: ' \n ' } },
    expected: null,
  },
  {
    rule: 'renders the scenario greeting in a scenario-only chat',
    given: { scenario: { ...HARBOR, firstMessage: '{{user}}, {{scenario}}' } },
    expected: 'Алексей, Порт в тумане.',
  },
  {
    rule: 'seeds nothing for a blank card greeting',
    given: { character: { ...ARIA, firstMessage: ' \n ' } },
    expected: null,
  },
  {
    rule: 'reads the scenario placeholder of a card greeting from the card',
    given: { character: { ...ARIA, firstMessage: '{{scenario}}' } },
    expected: 'Мастерская у моря.',
  },
  {
    rule: 'names the character in the greeting of the scenario it is bound with',
    given: { character: ARIA, scenario: { ...HARBOR, firstMessage: '{{char}}: {{scenario}}' } },
    expected: 'Ария: Порт в тумане.',
  },
  {
    rule: 'does not fall back to the card scenario when the bound scenario is empty',
    given: { character: ARIA, scenario: { ...HARBOR, content: '', firstMessage: '{{char}}: {{scenario}}' } },
    expected: 'Ария:',
  },
  {
    rule: 'renders the example messages and the persona, with the names inside them',
    given: { character: { ...ARIA, firstMessage: '{{userPersona}}\n{{mesExample}}' } },
    expected: 'Смотритель маяка, старый друг Ария.\nАлексей: Можно войти?\nАрия: Входи, Алексей 🌊',
  },
  {
    rule: 'keeps the blocks that ask for the example messages and the persona',
    given: {
      character: ARIA,
      scenario: { ...HARBOR, firstMessage: '{{#if userPersona}}Персона.{{/if}}{{#if mesExample}} Примеры.{{/if}}' },
    },
    expected: 'Персона. Примеры.',
  },
  {
    rule: 'drops the blocks and the placeholders of an empty persona and empty example messages',
    given: {
      character: {
        ...ARIA,
        exampleDialogue: '',
        firstMessage:
          '{{#if userPersona}}Персона.{{/if}}{{#if mesExample}}Примеры.{{/if}}{{char}}{{mesExample}}{{userPersona}}',
      },
      userPersona: '',
    },
    expected: 'Ария',
  },
  {
    rule: 'renders the persona in a scenario-only chat, where there are no example messages',
    given: {
      scenario: { ...HARBOR, firstMessage: '{{userPersona}}{{mesExample}}' },
      userPersona: 'Смотритель маяка.',
    },
    expected: 'Смотритель маяка.',
  },
  {
    rule: 'leaves every character variable of a scenario greeting empty without a character',
    given: {
      scenario: { ...HARBOR, firstMessage: '[{{char}}{{description}}{{personality}}{{mesExample}}] {{scenario}}' },
    },
    expected: '[] Порт в тумане.',
  },
  {
    rule: 'keeps the text of example messages with a broken template as it is written',
    given: { character: { ...ARIA, exampleDialogue: '{{#if user}}обрыв', firstMessage: '{{mesExample}}' } },
    expected: '{{#if user}}обрыв',
  },
  {
    rule: 'stops at a persona that refers to itself',
    given: { character: { ...ARIA, firstMessage: '{{userPersona}}' }, userPersona: 'Я — {{userPersona}}' },
    expected: 'Я — Я — {{userPersona}}',
  },
  {
    rule: 'keeps a greeting whose placeholders all render to nothing as an empty message',
    given: { scenario: { ...HARBOR, firstMessage: '{{char}}' } },
    expected: '',
  },
];

describe('planNewChat', () => {
  it.each(TITLE_CASES)('$rule', ({ expected, given }) => {
    expect(planNewChat({ ...BARE_CHAT, ...given }).title).toBe(expected);
  });

  it.each(GREETING_CASES)('$rule', ({ expected, given }) => {
    expect(planNewChat({ ...BARE_CHAT, ...given }).greeting).toBe(expected);
  });

  it('copies the library prompt as it is written, with its origin', () => {
    const { generationSettings } = planNewChat({ ...BARE_CHAT, character: ARIA, libraryPrompt: NOTE_KEEPER });

    expect(generationSettings).toEqual({
      ...createDefaultChatGenerationSettings(),
      systemPrompt: NOTE_KEEPER.text,
      systemPromptOrigin: {
        baselineRevision: NOTE_KEEPER.revision,
        baselineText: NOTE_KEEPER.text,
        promptId: NOTE_KEEPER.id,
      },
    });
  });

  it('keeps the default settings and world notes without a library prompt', () => {
    expect(planNewChat({ ...BARE_CHAT, character: ARIA, scenario: HARBOR })).toMatchObject({
      generationSettings: createDefaultChatGenerationSettings(),
      worldNotes: createDefaultChatWorldNotes(),
    });
  });

  it.each([true, false])('takes world notes enabled from a library prompt that says %s', (keepWorldNotes) => {
    const { worldNotes } = planNewChat({ ...BARE_CHAT, libraryPrompt: { ...NOTE_KEEPER, keepWorldNotes } });

    expect(worldNotes).toEqual({ ...createDefaultChatWorldNotes(), enabled: keepWorldNotes });
  });
});
