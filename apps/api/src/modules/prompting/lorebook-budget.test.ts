import type { ChatMessageDto } from '@immersion/contracts/chats';
import type { PromptSubject, TriggeredLorebook } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import { enabledWorldNotes } from '../../test-support/world-notes-fixture.js';
import {
  type BuildChatReplyPromptInput,
  buildChatReplyPromptBundleWithTokenCounter,
  type ChatReplyPromptBundle,
} from './application/build-chat-reply-prompt.js';
import { heuristicTokenCounter, type TokenCounter } from './application/token-counter.js';

const REPLY_LIMIT = 100;
const MOST_OVERCHARGED_PER_LOREBOOK = 17;

const HARBOUR: TriggeredLorebook = {
  entries: [
    { content: 'Маяк погас сто лет назад.', keys: ['маяк'], priority: 7 },
    { content: 'Причал занесло песком.', keys: ['причал'], priority: 1 },
  ],
  name: 'Гавань',
};

const FOREST: TriggeredLorebook = {
  entries: [{ content: 'Дуб старше города.', keys: ['дуб', 'лес'], priority: 3 }],
  name: 'Лес',
};

const WORLD = [HARBOUR, FOREST];
const LAST_MESSAGE = 'Где маяк?';

const WHOLE_WORLD = [
  'World context:',
  'Lorebook «Гавань»:',
  '- (маяк): Маяк погас сто лет назад.',
  '- (причал): Причал занесло песком.',
  '',
  'Lorebook «Лес»:',
  '- (дуб, лес): Дуб старше города.',
].join('\n');

interface RecordingCounter extends TokenCounter {
  readonly calls: string[][];
}

function countingBy(tokensOf: (text: string) => number): RecordingCounter {
  const calls: string[][] = [];

  return {
    calls,
    countTokens: async (texts) => {
      calls.push(texts);

      return { counts: texts.map(tokensOf), method: 'exact' };
    },
  };
}

function characterCounter(): RecordingCounter {
  return countingBy((text) => text.length);
}

function message(id: string, content: string, role: ChatMessageDto['role'] = 'user'): ChatMessageDto {
  return {
    attachments: [],
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    id,
    reasoning: null,
    role,
    stoppedAtTokenLimit: false,
  };
}

interface PromptSetup extends Partial<BuildChatReplyPromptInput> {
  readonly promptBudget: number;
}

function promptWithin(
  { promptBudget, ...overrides }: PromptSetup,
  counter: TokenCounter = characterCounter(),
): Promise<ChatReplyPromptBundle> {
  return buildChatReplyPromptBundleWithTokenCounter(
    {
      samplerPreset: samplerPresetFixture({
        contextTrimStrategy: 'trim_start',
        maxContextLength: promptBudget + REPLY_LIMIT,
        maxTokens: REPLY_LIMIT,
      }),
      session: chatSessionFixture({ messages: [message('last', LAST_MESSAGE)] }),
      settings: settingsOverviewFixture(),
      subject: { mode: 'plain' },
      triggeredLorebooks: WORLD,
      ...overrides,
    },
    counter,
  );
}

function sizeOf(role: ChatMessageDto['role'], content: string): number {
  return `${role}\n${content}`.length;
}

const LAST_MESSAGE_SIZE = sizeOf('user', LAST_MESSAGE);
const WHOLE_PROMPT_SIZE = sizeOf('system', WHOLE_WORLD) + LAST_MESSAGE_SIZE;

describe('triggered lorebook entries in the context budget', () => {
  it('sends every entry that fits, and asks the tokenizer for nothing beyond the prompt itself', async () => {
    const counter = characterCounter();

    const { diagnostics, messages } = await promptWithin({ promptBudget: WHOLE_PROMPT_SIZE }, counter);

    expect(messages[0]).toEqual({ content: WHOLE_WORLD, role: 'system' });
    expect(diagnostics).toMatchObject({ budgetStatus: 'fits', droppedLorebookEntryCount: 0 });
    expect(counter.calls.flat()).toEqual([`system\n${WHOLE_WORLD}`, `user\n${LAST_MESSAGE}`]);
  });

  it('drops the entry of the lowest priority in the chat one token short, and counts what is sent', async () => {
    const { diagnostics, messages } = await promptWithin({ promptBudget: WHOLE_PROMPT_SIZE - 1 });
    const sent = WHOLE_WORLD.replace('- (причал): Причал занесло песком.\n', '');

    expect(messages.map(({ content }) => content)).toEqual([sent, LAST_MESSAGE]);
    expect(diagnostics).toMatchObject({
      budgetStatus: 'trimmed',
      droppedLorebookEntryCount: 1,
      systemPromptText: sent,
      tokenCountMethod: 'exact',
      tokenEstimate: {
        finalTotal: sizeOf('system', sent) + LAST_MESSAGE_SIZE,
        system: sizeOf('system', sent),
      },
      trimmedMessageCount: 0,
    });
  });

  it('a lorebook heading disappears with its last entry', async () => {
    const { diagnostics, messages } = await promptWithin({ promptBudget: 120 });

    expect(messages[0]?.content).toBe('World context:\nLorebook «Гавань»:\n- (маяк): Маяк погас сто лет назад.');
    expect(diagnostics.droppedLorebookEntryCount).toBe(2);
  });

  it('trims the history fully before any entry is dropped, and never the last message', async () => {
    const history = [message('old', 'Мы вышли на берег.'), message('recent', 'Туман.', 'assistant')];
    const session = chatSessionFixture({ messages: [...history, message('last', LAST_MESSAGE)] });

    const { diagnostics, messages } = await promptWithin({ promptBudget: WHOLE_PROMPT_SIZE, session });

    expect(messages.map(({ content }) => content)).toEqual([WHOLE_WORLD, LAST_MESSAGE]);
    expect(diagnostics).toMatchObject({
      budgetStatus: 'trimmed',
      droppedLorebookEntryCount: 0,
      trimmedMessageIds: ['old', 'recent'],
    });
  });

  it('gives the history the room a dropped entry leaves', async () => {
    const session = chatSessionFixture({
      messages: [
        message('old', 'Мы вышли на берег и долго шли вдоль воды.'),
        message('recent', 'Туман.', 'assistant'),
        message('last', LAST_MESSAGE),
      ],
    });

    const { diagnostics, messages } = await promptWithin({ promptBudget: WHOLE_PROMPT_SIZE - 1, session });

    expect(messages.slice(1).map(({ content }) => content)).toEqual(['Туман.', LAST_MESSAGE]);
    expect(diagnostics).toMatchObject({ droppedLorebookEntryCount: 1, trimmedMessageIds: ['old'] });
    expect(diagnostics.tokenEstimate.finalTotal).toBeLessThan(WHOLE_PROMPT_SIZE);
  });

  it('charges the instruction after the last message before the entries', async () => {
    const trailingUserInstruction = 'Продолжай с того же места.';

    const { diagnostics, messages } = await promptWithin({ promptBudget: WHOLE_PROMPT_SIZE, trailingUserInstruction });

    expect(messages.slice(1).map(({ content }) => content)).toEqual([LAST_MESSAGE, trailingUserInstruction]);
    expect(diagnostics.droppedLorebookEntryCount).toBe(1);
  });

  it('reports a refusal by the prompt without entries when the system prompt and the last message alone exceed the budget', async () => {
    const counter = characterCounter();
    const session = chatSessionFixture({
      messages: [message('last', LAST_MESSAGE)],
      worldNotes: enabledWorldNotes({ text: 'Туман. '.repeat(40) }),
    });

    const { diagnostics, messages } = await promptWithin({ promptBudget: 200, session }, counter);

    expect(diagnostics).toMatchObject({ budgetStatus: 'system-exceeds-budget', droppedLorebookEntryCount: 3 });
    expect(diagnostics.tokenEstimate.finalTotal).toBe(sizeOf('system', messages[0]?.content ?? '') + LAST_MESSAGE_SIZE);
    expect(messages[0]?.content.startsWith('World notes:')).toBe(true);
    expect(counter.calls.flat().filter((text) => text.startsWith('- ('))).toEqual([]);
  });

  it.each([
    ['no context window', 0, 'unlimited'],
    ['a reply limit that fills the context', REPLY_LIMIT, 'reply-exceeds-context'],
  ])('drops no entry with %s', async (_name, maxContextLength, budgetStatus) => {
    const { diagnostics, messages } = await promptWithin({
      promptBudget: 0,
      samplerPreset: samplerPresetFixture({ maxContextLength, maxTokens: REPLY_LIMIT }),
    });

    expect(messages[0]?.content).toBe(WHOLE_WORLD);
    expect(diagnostics).toMatchObject({ budgetStatus, droppedLorebookEntryCount: 0 });
  });

  it('gives up entries for the reply room of a chat without a reply limit', async () => {
    const { diagnostics } = await promptWithin({
      promptBudget: 0,
      samplerPreset: samplerPresetFixture({ maxContextLength: 300, maxTokens: 'unlimited' }),
    });

    expect(diagnostics).toMatchObject({ budgetStatus: 'trimmed', droppedLorebookEntryCount: 1 });
    expect(diagnostics.tokenEstimate.finalTotal).toBeLessThanOrEqual(150);
  });
});

describe('triggered lorebook entries and the prompts a user writes', () => {
  const CARD: Extract<PromptSubject, { mode: 'character' }> = {
    character: { description: null, mesExample: null, name: 'Лиара', personality: null, systemPrompt: null },
    mode: 'character',
    scene: null,
  };
  const TEMPLATE = 'Веди {{char}}. {{lorebooks}}';

  it('a prompt written in the chat renders no entry, so none is charged, dropped or counted', async () => {
    const counter = characterCounter();
    const systemPrompt = 'Свой промпт. '.repeat(30);
    const session = chatSessionFixture({ messages: [message('last', LAST_MESSAGE)], systemPrompt });

    const refused = await promptWithin({ promptBudget: 200, session }, counter);
    const fitting = await promptWithin({ promptBudget: 500, session }, counter);

    expect(refused.diagnostics).toMatchObject({
      budgetStatus: 'system-exceeds-budget',
      droppedLorebookEntryCount: 0,
      tokenEstimate: { system: sizeOf('system', systemPrompt.trimEnd()) },
    });
    expect(fitting.diagnostics).toMatchObject({ budgetStatus: 'fits', droppedLorebookEntryCount: 0 });
    expect(counter.calls.flat().filter((text) => text.includes('Lorebook') || text.startsWith('- ('))).toEqual([]);
  });

  it.each([
    ['a profile template', { ...CARD }, { profile: { systemPromptTemplate: TEMPLATE } }],
    ["the card's own prompt", { ...CARD, character: { ...CARD.character, systemPrompt: TEMPLATE } }, {}],
  ])('entries stay ahead of %s, which has no place of its own for them', async (_name, subject, settings) => {
    const { diagnostics, messages } = await promptWithin({
      promptBudget: 175,
      settings: settingsOverviewFixture(settings),
      subject,
    });

    expect(diagnostics).toMatchObject({ budgetStatus: 'trimmed', droppedLorebookEntryCount: 2 });
    expect(messages[0]?.content).toBe(
      [
        'World context:\nLorebook «Гавань»:\n- (маяк): Маяк погас сто лет назад.',
        'Веди Лиара. {{lorebooks}}',
        'Reply in the same language as the user.',
      ].join('\n\n'),
    );
  });
});

describe('counting triggered lorebook entries', () => {
  const crowd: TriggeredLorebook[] = Array.from({ length: 5 }, (_, book) => ({
    entries: Array.from({ length: 100 }, (_unused, index) => ({
      content: `Житель ${book}-${index} хранит тайну.`,
      keys: ['житель'],
      priority: (index * 37 + book) % 11,
    })).sort((left, right) => right.priority - left.priority),
    name: `Город ${book}`,
  }));

  it('counts each entry and heading of a crowd once', async () => {
    const counter = characterCounter();

    const { diagnostics } = await promptWithin({ promptBudget: 3000, triggeredLorebooks: crowd }, counter);

    const texts = counter.calls.flat();
    expect(diagnostics.tokenCountMethod).toBe('exact');
    expect(diagnostics.droppedLorebookEntryCount).toBeGreaterThan(400);
    expect(texts.filter((text) => text.startsWith('- ('))).toHaveLength(500);
    expect(texts.length).toBeLessThanOrEqual(515);
  });

  it('a prompt that costs more than its pieces still fits, after a few more counts', async () => {
    const perEntry = 9;
    const counter = countingBy(
      (text) => text.length + (text.startsWith('system\n') ? perEntry * text.split('\n- (').length : 0),
    );

    const { diagnostics, messages } = await promptWithin({ promptBudget: 6000, triggeredLorebooks: crowd }, counter);

    expect(diagnostics.budgetStatus).toBe('trimmed');
    expect(diagnostics.droppedLorebookEntryCount).toBeLessThan(500);
    expect(messages[0]?.content).toContain('- (житель)');
    expect(diagnostics.tokenEstimate.finalTotal).toBeLessThanOrEqual(6000);
    expect(counter.calls.length).toBeLessThan(15);
  });

  it.each([
    { content: 'хранит тайну старого маяка и молчит о ней.', name: 'long' },
    { content: 'Жив.', name: 'short' },
  ])('leaves out at most one entry of four hundred $name ones that would still fit', async ({ content }) => {
    const entries = Array.from({ length: 400 }, (_, index) => ({
      content: `${100 + index} ${content}`,
      keys: ['житель'],
      priority: 0,
    }));
    const tokensWith = async (count: number): Promise<number> => {
      const { diagnostics } = await promptWithin(
        { promptBudget: 100_000, triggeredLorebooks: [{ entries: entries.slice(0, count), name: 'Город' }] },
        heuristicTokenCounter,
      );

      return diagnostics.tokenEstimate.finalTotal;
    };
    const whole = await tokensWith(entries.length);

    for (let missing = 1; missing <= 60; missing += 1) {
      const promptBudget = whole - missing;
      const { diagnostics } = await promptWithin(
        { promptBudget, triggeredLorebooks: [{ entries, name: 'Город' }] },
        heuristicTokenCounter,
      );
      const keptCount = entries.length - diagnostics.droppedLorebookEntryCount;

      expect(diagnostics.tokenEstimate.finalTotal).toBeLessThanOrEqual(promptBudget);
      expect(await tokensWith(Math.min(entries.length, keptCount + 2))).toBeGreaterThan(promptBudget);
    }
  });

  it('gives up on the entries when any prompt that holds one is over the budget', async () => {
    const counter = countingBy((text) => (text.includes('World context:\nLorebook') ? 1_000_000 : text.length));

    const { diagnostics } = await promptWithin({ promptBudget: 6000, triggeredLorebooks: crowd }, counter);

    expect(diagnostics).toMatchObject({ budgetStatus: 'trimmed', droppedLorebookEntryCount: 500 });
    expect(counter.calls.length).toBeLessThan(15);
  });

  it('drops the same entries by the estimate as by a tokenizer that agrees with it', async () => {
    const setup = { promptBudget: 700, triggeredLorebooks: crowd };

    const estimated = await promptWithin(setup, heuristicTokenCounter);
    const counted = await promptWithin(
      setup,
      countingBy((text) => Math.max(1, Math.ceil(text.length / 4))),
    );

    expect(estimated.diagnostics.tokenCountMethod).toBe('approximate');
    expect(counted.diagnostics.tokenCountMethod).toBe('exact');
    expect(estimated.diagnostics.droppedLorebookEntryCount).toBeGreaterThan(0);
    expect(estimated.messages).toEqual(counted.messages);
  });

  it.each([
    { lostAt: 2, promptBudget: 700 },
    { lostAt: 3, promptBudget: 700 },
    { lostAt: 4, promptBudget: 700 },
    { lostAt: 5, promptBudget: 700 },
    { lostAt: 6, promptBudget: 700 },
    { lostAt: 5, promptBudget: 3000 },
    { lostAt: 6, promptBudget: 3000 },
    { lostAt: 7, promptBudget: 3000 },
  ])('a tokenizer lost at request $lostAt within $promptBudget leaves the prompt the estimate alone gives', async ({
    lostAt,
    promptBudget,
  }) => {
    const setup = { promptBudget, triggeredLorebooks: crowd };
    let calls = 0;
    const failing: TokenCounter = {
      countTokens: async (texts, options) => {
        calls += 1;

        return calls < lostAt
          ? { counts: texts.map((text) => text.length), method: 'exact' }
          : heuristicTokenCounter.countTokens(texts, options);
      },
    };

    const bundle = await promptWithin(setup, failing);

    expect(calls).toBeGreaterThanOrEqual(lostAt);
    expect(bundle.diagnostics.tokenCountMethod).toBe('approximate');
    expect(bundle.diagnostics.droppedLorebookEntryCount).toBe(
      (await promptWithin(setup, heuristicTokenCounter)).diagnostics.droppedLorebookEntryCount,
    );
  });

  it('stops offering unused room after four more choices, however much room each one leaves', async () => {
    const counter = countingBy((text) => (text.startsWith('system\n') ? Math.ceil(text.length / 2) : text.length));

    const { diagnostics } = await promptWithin({ promptBudget: 3000, triggeredLorebooks: crowd }, counter);

    const countedPrompts = counter.calls.flat().filter((text) => text.startsWith('system\n') && text.includes('\n- ('));
    expect(diagnostics.budgetStatus).toBe('trimmed');
    expect(new Set(countedPrompts).size).toBe(1 + 1 + 4);
  });

  it.each([
    { counted: 'the entries', request: 4 },
    { counted: 'a wider choice of them', request: 6 },
  ])('passes the cancel on while $counted are counted and rejects with its reason', async ({ request }) => {
    const controller = new AbortController();
    const reason = new Error('Клиент ушёл.');
    let requests = 0;
    const counter: TokenCounter = {
      countTokens: async (texts, options) => {
        requests += 1;
        if (requests === request) {
          controller.abort(reason);
        }
        options?.signal?.throwIfAborted();

        return { counts: texts.map((text) => text.length), method: 'exact' };
      },
    };

    await expect(
      buildChatReplyPromptBundleWithTokenCounter(
        {
          samplerPreset: samplerPresetFixture({ maxContextLength: 3100, maxTokens: REPLY_LIMIT }),
          session: chatSessionFixture({ messages: [message('last', LAST_MESSAGE)] }),
          settings: settingsOverviewFixture(),
          subject: { mode: 'plain' },
          triggeredLorebooks: crowd,
        },
        counter,
        { signal: controller.signal },
      ),
    ).rejects.toBe(reason);
    expect(requests).toBe(request);
  });

  it('fits the budget and drops only entries that would not fit beside the ones ranked above them', async () => {
    const books = crowd.map(({ entries, name }) => ({ entries: entries.slice(0, 12), name }));
    const ranked = books
      .flatMap(({ entries, name }) => entries.map((entry) => ({ entry, name })))
      .sort((left, right) => right.entry.priority - left.entry.priority);

    for (let promptBudget = 120; promptBudget < 3000; promptBudget += 67) {
      const { diagnostics, messages } = await promptWithin({ promptBudget, triggeredLorebooks: books });
      const sent = messages[0]?.role === 'system' ? messages[0].content : '';
      const isKept = ({ entry }: (typeof ranked)[number]) => sent.includes(`: ${entry.content}`);

      expect(diagnostics.tokenEstimate.finalTotal).toBeLessThanOrEqual(promptBudget);
      expect(diagnostics.droppedLorebookEntryCount).toBe(ranked.filter((candidate) => !isKept(candidate)).length);

      for (const [rank, candidate] of ranked.entries()) {
        if (isKept(candidate)) {
          continue;
        }
        const wanted = new Set([...ranked.slice(0, rank).filter(isKept), candidate].map(({ entry }) => entry));
        const withCandidate = await promptWithin({
          promptBudget: 1_000_000,
          triggeredLorebooks: books
            .map(({ entries, name }) => ({ entries: entries.filter((entry) => wanted.has(entry)), name }))
            .filter(({ entries }) => entries.length > 0),
        });

        expect(withCandidate.diagnostics.tokenEstimate.finalTotal).toBeGreaterThan(
          promptBudget - MOST_OVERCHARGED_PER_LOREBOOK * books.length,
        );
      }
    }
  });
});
