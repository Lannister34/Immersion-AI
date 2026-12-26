import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { PromptSubject } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';
import { chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import {
  type BuildChatReplyPromptInput,
  buildChatReplyPromptBundleWithTokenCounter,
  type ChatReplyPromptBundle,
} from './application/build-chat-reply-prompt.js';
import { heuristicTokenCounter } from './application/token-counter.js';

const settings = settingsOverviewFixture({ profile: { systemPromptTemplate: 'Global system prompt.' } });

type CharacterPromptSubject = Extract<PromptSubject, { mode: 'character' }>;
type PromptCharacterSnapshot = CharacterPromptSubject['character'];

const roleplaySubject: CharacterPromptSubject = {
  character: {
    description: 'Дракон-книжник из Виндхолла.',
    mesExample: null,
    name: 'Эмбер',
    personality: 'Добродушный, любопытный.',
    systemPrompt: null,
  },
  mode: 'character',
  scene: 'Ночь, метель, постоялый двор.',
};

const defaultSamplerPreset = samplerPresetFixture();

const LANGUAGE_RULE = 'Reply in the same language as the user.';

function buildSession(
  messages: ChatSessionDto['messages'],
  systemPrompt: string | null = null,
  additionalInstructions: string | null = null,
): ChatSessionDto {
  return chatSessionFixture({ additionalInstructions, messages, systemPrompt });
}

function buildEstimatedBundle(input: BuildChatReplyPromptInput): Promise<ChatReplyPromptBundle> {
  return buildChatReplyPromptBundleWithTokenCounter(input, heuristicTokenCounter);
}

describe('the chat reply prompt', () => {
  it('uses a chat-owned system prompt instead of the global template', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: defaultSamplerPreset,
      session: buildSession(
        [
          {
            attachments: [],
            reasoning: null,
            stoppedAtTokenLimit: false,
            content: 'Hello.',
            createdAt: '2026-01-01T00:00:00.000Z',
            id: 'm1',
            role: 'user',
          },
        ],
        'Chat-level system prompt for {{user}}.',
      ),
      settings,
      subject: { mode: 'plain' },
    });

    expect(prompt[0]).toMatchObject({
      role: 'system',
      content: 'Chat-level system prompt for Tester.',
    });
    expect(prompt[0]?.content).not.toContain('Global system prompt.');
  });

  it('appends chat additional instructions to the end of the assembled system prompt', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      triggeredLorebooks: [
        { entries: [{ content: 'Виндхолл — город на скале.', keys: ['Виндхолл'], priority: 0 }], name: 'Мир' },
      ],
      samplerPreset: defaultSamplerPreset,
      session: buildSession(
        [
          {
            attachments: [],
            content: 'Привет.',
            createdAt: '2026-01-01T00:00:00.000Z',
            id: 'm1',
            reasoning: null,
            stoppedAtTokenLimit: false,
            role: 'user',
          },
        ],
        null,
        'Отвечай короче обычного.',
      ),
      settings,
      subject: roleplaySubject,
    });
    const systemContent = prompt[0]?.content ?? '';

    expect(prompt[0]?.role).toBe('system');
    expect(systemContent).toContain('Виндхолл — город на скале.');
    expect(systemContent.trimEnd().endsWith('Отвечай короче обычного.')).toBe(true);
  });

  it('lets a manual chat prompt replace the whole assembled system message', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      triggeredLorebooks: [
        { entries: [{ content: 'Виндхолл — город на скале.', keys: ['Виндхолл'], priority: 0 }], name: 'Мир' },
      ],
      samplerPreset: defaultSamplerPreset,
      session: buildSession(
        [
          {
            attachments: [],
            content: 'Привет.',
            createdAt: '2026-01-01T00:00:00.000Z',
            id: 'm1',
            reasoning: null,
            stoppedAtTokenLimit: false,
            role: 'user',
          },
        ],
        'Только этот текст уходит в модель.',
        'Эти инструкции применяться не должны.',
      ),
      settings: {
        ...settings,
        profile: { ...settings.profile, responseLanguage: 'ru' },
      },
      subject: roleplaySubject,
    });

    expect(prompt[0]).toEqual({
      role: 'system',
      content: 'Только этот текст уходит в модель.',
    });
  });

  it('does not add global prompt context to generic chats without an explicit chat prompt', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: defaultSamplerPreset,
      session: buildSession([
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'Привет.',
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          role: 'user',
        },
      ]),
      settings: {
        ...settings,
        profile: {
          ...settings.profile,
          responseLanguage: 'ru',
          systemPromptTemplate: 'Roleplay prompt for {{user}}. Persona: {{userPersona}}.',
          userPersona: 'RP persona that must not leak into plain chats.',
        },
      },
      subject: { mode: 'plain' },
    });

    expect(prompt).toEqual([
      {
        role: 'user',
        content: 'Привет.',
      },
    ]);
  });

  it('leaves the stored reasoning of earlier replies out of the prompt', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: defaultSamplerPreset,
      session: buildSession([
        {
          attachments: [],
          content: 'Привет.',
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          reasoning: null,
          stoppedAtTokenLimit: false,
          role: 'user',
        },
        {
          attachments: [],
          content: 'Здравствуй.',
          createdAt: '2026-01-01T00:00:01.000Z',
          id: 'm2',
          reasoning: 'Прикину тон ответа.',
          stoppedAtTokenLimit: false,
          role: 'assistant',
        },
        {
          attachments: [],
          content: 'Как дела?',
          createdAt: '2026-01-01T00:00:02.000Z',
          id: 'm3',
          reasoning: null,
          stoppedAtTokenLimit: false,
          role: 'user',
        },
      ]),
      settings,
      subject: { mode: 'plain' },
    });

    expect(prompt).toContainEqual(expect.objectContaining({ content: 'Здравствуй.', role: 'assistant' }));
    expect(JSON.stringify(prompt)).not.toContain('Прикину тон ответа.');
  });

  it('keeps a message that carries only an image and skips one with neither text nor images', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: defaultSamplerPreset,
      session: buildSession([
        {
          attachments: [],
          content: 'Смотри.',
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          reasoning: null,
          stoppedAtTokenLimit: false,
          role: 'user',
        },
        {
          attachments: [{ id: 'photo.png', mimeType: 'image/png', url: '/api/chats/chat-1/attachments/photo.png' }],
          content: '',
          createdAt: '2026-01-01T00:00:01.000Z',
          id: 'm2',
          reasoning: null,
          stoppedAtTokenLimit: false,
          role: 'user',
        },
        {
          attachments: [],
          content: '   ',
          createdAt: '2026-01-01T00:00:02.000Z',
          id: 'm3',
          reasoning: null,
          stoppedAtTokenLimit: false,
          role: 'assistant',
        },
      ]),
      settings,
      subject: { mode: 'plain' },
    });

    expect(prompt).toEqual([
      { content: 'Смотри.', role: 'user' },
      { attachmentIds: ['photo.png'], content: '', role: 'user' },
    ]);
  });

  it('trims old transcript messages with trim_start when context budget is exceeded', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: {
        ...defaultSamplerPreset,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 10,
        maxTokens: 1,
      },
      session: buildSession([
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'old message that should be trimmed',
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          role: 'user',
        },
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'latest message stays even if it is large',
          createdAt: '2026-01-01T00:00:01.000Z',
          id: 'm2',
          role: 'user',
        },
      ]),
      settings,
      subject: { mode: 'plain' },
    });

    expect(prompt.map((message) => message.content).join('\n')).not.toContain('old message');
    expect(prompt.map((message) => message.content).join('\n')).toContain('latest message');
  });

  it('trims middle transcript messages with trim_middle when context budget is exceeded', async () => {
    const { messages: prompt } = await buildEstimatedBundle({
      samplerPreset: {
        ...defaultSamplerPreset,
        contextTrimStrategy: 'trim_middle',
        maxContextLength: 32,
        maxTokens: 1,
      },
      session: buildSession([
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'FIRST edge',
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          role: 'user',
        },
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'MIDDLE '.repeat(20),
          createdAt: '2026-01-01T00:00:01.000Z',
          id: 'm2',
          role: 'assistant',
        },
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'LATEST edge',
          createdAt: '2026-01-01T00:00:02.000Z',
          id: 'm3',
          role: 'user',
        },
      ]),
      settings,
      subject: { mode: 'plain' },
    });
    const content = prompt.map((message) => message.content).join('\n');

    expect(content).toContain('FIRST edge');
    expect(content).not.toContain('MIDDLE');
    expect(content).toContain('LATEST edge');
  });

  it('reserves reply tokens before applying the prompt context budget', async () => {
    const bundle = await buildEstimatedBundle({
      samplerPreset: {
        ...defaultSamplerPreset,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 48,
        maxTokens: 24,
      },
      session: buildSession([
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'old '.repeat(80),
          createdAt: '2026-01-01T00:00:00.000Z',
          id: 'm1',
          role: 'user',
        },
        {
          attachments: [],
          reasoning: null,
          stoppedAtTokenLimit: false,
          content: 'latest message stays',
          createdAt: '2026-01-01T00:00:01.000Z',
          id: 'm2',
          role: 'user',
        },
      ]),
      settings,
      subject: { mode: 'plain' },
    });
    const content = bundle.messages.map((message) => message.content).join('\n');

    expect(bundle.diagnostics.tokenEstimate).toMatchObject({
      promptBudget: 24,
      replyReservation: 24,
    });
    expect(bundle.diagnostics.trimmedMessageCount).toBeGreaterThan(0);
    expect(content).not.toContain('old old');
    expect(content).toContain('latest message stays');
  });
});

describe('character data in the chat reply prompt', () => {
  const cardCharacter: PromptCharacterSnapshot = {
    description: 'Дракон-книжник, наставник {{user}}.',
    mesExample: '<START>\n{{user}}: Что читаешь?\n{{char}}: Летопись Виндхолла, {{user}}.',
    name: 'Эмбер',
    personality: '{{char}} добродушен и любопытен.',
    systemPrompt: null,
  };
  const cardScenario = '{{user}} и {{char}} учатся в одном университете.';
  const renderedCard = {
    description: 'Дракон-книжник, наставник Tester.',
    exampleDialogue: '<START>\nTester: Что читаешь?\nЭмбер: Летопись Виндхолла, Tester.',
    personality: 'Эмбер добродушен и любопытен.',
    scenario: 'Tester и Эмбер учатся в одном университете.',
  };
  const userMessage: ChatSessionDto['messages'][number] = {
    attachments: [],
    content: 'Привет.',
    createdAt: '2026-01-01T00:00:00.000Z',
    id: 'm1',
    reasoning: null,
    stoppedAtTokenLimit: false,
    role: 'user',
  };

  function occurrences(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
  }

  async function systemContentFor(systemPromptTemplate: string, character: PromptCharacterSnapshot = cardCharacter) {
    const bundle = await buildEstimatedBundle({
      samplerPreset: defaultSamplerPreset,
      session: buildSession([userMessage]),
      settings: { ...settings, profile: { ...settings.profile, systemPromptTemplate } },
      subject: { character, mode: 'character', scene: cardScenario },
    });
    const systemMessage = bundle.messages.find((message) => message.role === 'system');

    return { bundle, content: systemMessage?.content ?? '' };
  }

  it('sends each card field exactly once when the settings template references the card fields', async () => {
    const { content } = await systemContentFor(
      'Ты {{char}}.\n{{description}}\n{{personality}}\n{{scenario}}\n{{mesExample}}',
    );

    expect(occurrences(content, renderedCard.description)).toBe(1);
    expect(occurrences(content, renderedCard.personality)).toBe(1);
    expect(occurrences(content, renderedCard.scenario)).toBe(1);
    expect(occurrences(content, renderedCard.exampleDialogue)).toBe(1);
    expect(occurrences(content, 'Летопись Виндхолла')).toBe(1);
  });

  it('sends each card field exactly once through the default character template', async () => {
    const { bundle, content } = await systemContentFor('');

    expect(bundle.diagnostics.promptSource.kind).toBe('default-template');
    expect(occurrences(content, renderedCard.description)).toBe(1);
    expect(occurrences(content, renderedCard.personality)).toBe(1);
    expect(occurrences(content, renderedCard.scenario)).toBe(1);
    expect(occurrences(content, renderedCard.exampleDialogue)).toBe(1);
  });

  it('never sends {{user}} or {{char}} from card fields unrendered', async () => {
    for (const template of ['', '{{description}} {{personality}} {{scenario}} {{mesExample}}']) {
      const { content } = await systemContentFor(template);

      expect(content).not.toMatch(/\{\{\s*(?:user|char)\s*\}\}/u);
    }
  });

  it('carries the example dialogue only through a template that references it', async () => {
    const { content } = await systemContentFor('Пиши как {{char}} и не говори за {{user}}.');

    expect(content).toBe(`Пиши как Эмбер и не говори за Tester.\n\n${LANGUAGE_RULE}`);
    expect(content).not.toContain('Что читаешь?');
    expect(content).not.toContain('Example dialogue');
  });

  it('leaves no empty example dialogue section in the default template for a card without examples', async () => {
    const { content } = await systemContentFor('', { ...cardCharacter, mesExample: null });

    expect(content).not.toContain('Example dialogue');
    expect(content).not.toMatch(/\n{3,}/u);
    expect(content).toContain(renderedCard.scenario);
  });

  it('keeps a template-looking {{unknown}} in a Cyrillic card field as written, once, and reports it', async () => {
    const { bundle, content } = await systemContentFor('{{description}}', {
      ...cardCharacter,
      description: 'Ёжик в тумане {{unknown}} — «ёлка», {{char}}.',
    });

    expect(content).toBe(`Ёжик в тумане {{unknown}} — «ёлка», Эмбер.\n\n${LANGUAGE_RULE}`);
    expect(occurrences(content, '{{unknown}}')).toBe(1);
    expect(bundle.diagnostics.renderer.unresolvedVariables).toEqual(['unknown']);
  });
});
