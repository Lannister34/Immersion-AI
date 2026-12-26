import type { ChatSessionDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';
import { chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import { enabledWorldNotes } from '../../test-support/world-notes-fixture.js';
import {
  buildChatReplyPromptBundleWithTokenCounter,
  type ChatReplyPromptBundle,
} from './application/build-chat-reply-prompt.js';
import type { TokenCounter } from './application/token-counter.js';

const settings = settingsOverviewFixture();

const defaultSamplerPreset = samplerPresetFixture();

function buildSession(messages: ChatSessionDto['messages'], systemPrompt: string | null = null): ChatSessionDto {
  return chatSessionFixture({ messages, systemPrompt, title: 'Budget test' });
}

function systemLine(id: string, content: string): ChatSessionDto['messages'][number] {
  return { ...userMessage(id, content), role: 'system' };
}

function userMessage(id: string, content: string): ChatSessionDto['messages'][number] {
  return {
    attachments: [],
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    id,
    reasoning: null,
    stoppedAtTokenLimit: false,
    role: 'user',
  };
}

function imageMessage(id: string, content: string, imageCount = 1): ChatSessionDto['messages'][number] {
  return {
    ...userMessage(id, content),
    attachments: Array.from({ length: imageCount }, (_, index) => ({
      id: `${id}-${index + 1}.png`,
      mimeType: 'image/png' as const,
      url: `/api/chats/chat-1/attachments/${id}-${index + 1}.png`,
    })),
  };
}

interface RecordingTokenCounter extends TokenCounter {
  calls: string[][];
}

function buildFakeTokenCounter(costsBySubstring: Record<string, number>): RecordingTokenCounter {
  const calls: string[][] = [];

  return {
    calls,
    countTokens: (texts) => {
      calls.push(texts);

      return Promise.resolve({
        counts: texts.map((text) => {
          for (const [needle, cost] of Object.entries(costsBySubstring)) {
            if (text.includes(needle)) {
              return cost;
            }
          }

          return 1;
        }),
        method: 'exact' as const,
      });
    },
  };
}

describe('token-accurate context budgeting', () => {
  it('trims the oldest messages by real token counts with trim_start, counting the system prompt inside the budget left after the reply reservation', async () => {
    const tokenCounter = buildFakeTokenCounter({
      LATEST: 10,
      MIDDLE: 10,
      OLDEST: 10,
      SYSCUSTOM: 5,
    });
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 25,
          maxTokens: 5,
        },
        session: buildSession(
          [userMessage('m1', 'OLDEST'), userMessage('m2', 'MIDDLE'), userMessage('m3', 'LATEST')],
          'SYSCUSTOM prompt',
        ),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter,
    );

    expect(bundle.diagnostics.tokenEstimate).toMatchObject({
      finalTotal: 15,
      promptBudget: 20,
      replyReservation: 5,
      system: 5,
      transcriptAfterTrim: 10,
      transcriptBeforeTrim: 30,
    });
    expect(bundle.diagnostics.tokenCountMethod).toBe('exact');
    expect(bundle.diagnostics.trimmedMessageCount).toBe(2);
    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'LATEST']);
  });

  it('drops middle messages by real token counts with trim_middle', async () => {
    const tokenCounter = buildFakeTokenCounter({
      FIRST: 5,
      LATEST: 5,
      MIDDLE: 10,
    });
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_middle',
          maxContextLength: 16,
          maxTokens: 4,
        },
        session: buildSession([userMessage('m1', 'FIRST'), userMessage('m2', 'MIDDLE'), userMessage('m3', 'LATEST')]),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter,
    );

    expect(bundle.messages.map((message) => message.content)).toEqual(['FIRST', 'LATEST']);
    expect(bundle.diagnostics.trimmedMessageCount).toBe(1);
    expect(bundle.diagnostics.tokenEstimate.finalTotal).toBe(10);
  });

  it('pins the continued message together with the trailing instruction even over budget, trimming only older messages', async () => {
    const tokenCounter = buildFakeTokenCounter({
      CONTINUE: 8,
      LATEST: 5,
      OLD: 6,
    });
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 12,
          maxTokens: 2,
        },
        session: buildSession([userMessage('m1', 'OLD'), userMessage('m2', 'LATEST')]),
        settings,
        trailingUserInstruction: 'CONTINUE the reply.',
        subject: { mode: 'plain' },
      },
      tokenCounter,
    );

    expect(bundle.messages).toEqual([
      {
        role: 'user',
        content: 'LATEST',
      },
      {
        role: 'user',
        content: 'CONTINUE the reply.',
      },
    ]);
    expect(bundle.diagnostics.tokenEstimate.transcriptAfterTrim).toBe(13);
    expect(bundle.diagnostics.tokenEstimate.transcriptBeforeTrim).toBe(15);
    expect(bundle.diagnostics.trimmedMessageCount).toBe(1);
  });

  it('keeps the trailing instruction last when the transcript fits the budget', async () => {
    const tokenCounter = buildFakeTokenCounter({
      CONTINUE: 3,
      LATEST: 2,
      OLD: 2,
    });
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_middle',
          maxContextLength: 100,
          maxTokens: 10,
        },
        session: buildSession([userMessage('m1', 'OLD'), userMessage('m2', 'LATEST')]),
        settings,
        trailingUserInstruction: 'CONTINUE the reply.',
        subject: { mode: 'plain' },
      },
      tokenCounter,
    );

    expect(bundle.messages.map((message) => message.content)).toEqual(['OLD', 'LATEST', 'CONTINUE the reply.']);
    expect(bundle.diagnostics.trimmedMessageCount).toBe(0);
    expect(bundle.diagnostics.budgetStatus).toBe('fits');
    expect(tokenCounter.calls.flat()).toEqual(['user\nLATEST', 'user\nCONTINUE the reply.', 'user\nOLD']);
  });
});

describe('trim_middle past an oversized message', () => {
  const preset = {
    ...defaultSamplerPreset,
    contextTrimStrategy: 'trim_middle' as const,
    maxContextLength: 40,
    maxTokens: 5,
  };

  it('keeps the latest history after a greeting larger than the budget and names what it dropped', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: preset,
        session: buildSession([
          userMessage('greeting', 'GREETING'),
          userMessage('m2', 'EARLY'),
          userMessage('m3', 'RECENT'),
          userMessage('m4', 'LATEST'),
        ]),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({ EARLY: 20, GREETING: 500, LATEST: 10, RECENT: 10 }),
    );

    expect(bundle.messages.map((message) => message.content)).toEqual(['RECENT', 'LATEST']);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual(['greeting', 'm2']);
    expect(bundle.diagnostics.trimmedMessageCount).toBe(2);
    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
  });
});

describe('imported system lines in the transcript', () => {
  const costs = { LATEST: 10, NARRATOR: 10, OPENING: 10, RECENT: 10, SYSCUSTOM: 5 };
  const importedChat = [
    userMessage('m1', 'OPENING'),
    systemLine('m2', 'NARRATOR early'),
    userMessage('m3', 'RECENT'),
    systemLine('m4', 'NARRATOR late'),
    userMessage('m5', 'LATEST'),
  ];

  it('trims an imported narrator line in chronological order and keeps a later one in its place', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 40,
          maxTokens: 5,
        },
        session: buildSession(importedChat, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages).toEqual([
      { content: 'SYSCUSTOM prompt', role: 'system' },
      { content: 'RECENT', role: 'user' },
      { content: 'NARRATOR late', role: 'system' },
      { content: 'LATEST', role: 'user' },
    ]);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual(['m1', 'm2']);
    expect(bundle.diagnostics.tokenEstimate).toMatchObject({
      finalTotal: 35,
      system: 5,
      transcriptAfterTrim: 30,
      transcriptBeforeTrim: 50,
    });
  });

  it('never takes a leading imported line for the assembled system message of a chat that has none', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 25,
          maxTokens: 5,
        },
        session: buildSession([systemLine('m1', 'NARRATOR'), userMessage('m2', 'RECENT'), userMessage('m3', 'LATEST')]),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages.map((message) => message.content)).toEqual(['RECENT', 'LATEST']);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual(['m1']);
    expect(bundle.diagnostics.systemMessageIncluded).toBe(false);
    expect(bundle.diagnostics.tokenEstimate.system).toBe(0);
  });

  it('pins the last line of the chat even when it is an imported system line', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 20,
          maxTokens: 5,
        },
        session: buildSession([userMessage('m1', 'RECENT'), systemLine('m2', 'NARRATOR')], 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'NARRATOR']);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual(['m1']);
    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
  });

  it('drops imported lines too when only the fixed parts of the prompt are kept', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_768, maxTokens: 32_768 },
        session: buildSession(importedChat, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('reply-exceeds-context');
    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'LATEST']);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('sends a history that fits unchanged, imported lines in place', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_768, maxTokens: 512 },
        session: buildSession(importedChat, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages.map((message) => message.content)).toEqual([
      'SYSCUSTOM prompt',
      'OPENING',
      'NARRATOR early',
      'RECENT',
      'NARRATOR late',
      'LATEST',
    ]);
    expect(bundle.diagnostics.trimmedMessageIds).toEqual([]);
    expect(bundle.diagnostics.systemMessageIncluded).toBe(true);
  });
});

describe('context budget status', () => {
  const history = [
    userMessage('m1', 'Привет, капитан.'),
    userMessage('m2', 'Шторм усиливается.'),
    userMessage('m3', 'Держим курс на маяк.'),
  ];

  it('reports reply-exceeds-context and keeps only the last message when the reply limit equals the context', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_768, maxTokens: 32_768 },
        session: buildSession(history, 'Системный промпт'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({}),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('reply-exceeds-context');
    expect(bundle.diagnostics.trimmedMessageCount).toBe(2);
    expect(bundle.messages.map((message) => message.content)).toEqual(['Системный промпт', 'Держим курс на маяк.']);
  });

  it('reports trimmed when a valid budget drops older messages', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 4,
          maxTokens: 2,
        },
        session: buildSession(history),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({}),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
    expect(bundle.diagnostics.trimmedMessageCount).toBe(1);
  });

  it('reports fits when the whole history fits the budget left after the reply limit', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_768, maxTokens: 32_764 },
        session: buildSession(history),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({}),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('fits');
    expect(bundle.diagnostics.trimmedMessageCount).toBe(0);
  });
});

describe('context budgeting without a reply limit', () => {
  const history = [
    userMessage('m1', 'OLDEST'),
    userMessage('m2', 'MIDDLE'),
    userMessage('m3', 'LATEST'),
  ] satisfies ChatSessionDto['messages'];
  const tokenCounter = (): RecordingTokenCounter =>
    buildFakeTokenCounter({ LATEST: 10_000, MIDDLE: 10_000, OLDEST: 10_000, SYSCUSTOM: 1_000 });

  it('leaves the reply max(2048, context / 8), 6000 of a 48000 window, and gives history the rest', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 48_000, maxTokens: 'unlimited' },
        serverContextSize: 48_000,
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('fits');
    expect(bundle.diagnostics.tokenEstimate).toMatchObject({ promptBudget: 42_000, replyReservation: 6000 });
    expect(bundle.messages.map((message) => message.content)).toEqual([
      'SYSCUSTOM prompt',
      'OLDEST',
      'MIDDLE',
      'LATEST',
    ]);
  });

  it('budgets against the window the server runs while a larger preset context waits to be applied', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 48_000,
          maxTokens: 'unlimited',
        },
        serverContextSize: 32_256,
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.tokenEstimate).toMatchObject({ promptBudget: 28_224, replyReservation: 4032 });
    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'MIDDLE', 'LATEST']);
  });

  it('budgets a cloud provider, whose window is unknown, by the preset context', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 30_000,
          maxTokens: 'unlimited',
        },
        serverContextSize: null,
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.tokenEstimate).toMatchObject({ promptBudget: 26_250, replyReservation: 3750 });
    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'MIDDLE', 'LATEST']);
  });

  it('keeps every message and reports unlimited when neither the preset nor the server gives a window', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 0, maxTokens: 'unlimited' },
        serverContextSize: null,
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('unlimited');
    expect(bundle.messages).toHaveLength(4);
    expect(bundle.diagnostics.trimmedMessageCount).toBe(0);
  });

  it('keeps the explicit-limit reservation, so 32225 of 32256 leaves 31 tokens and reports the fixed parts that do not fit', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_256, maxTokens: 32_225 },
        serverContextSize: 32_256,
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.tokenEstimate).toMatchObject({
      finalTotal: 11_000,
      promptBudget: 31,
      replyReservation: 32_225,
    });
    expect(bundle.diagnostics.budgetStatus).toBe('system-exceeds-budget');
  });

  it('reports a reply limit equal to the context as reply-exceeds-context and keeps only the fixed parts for the preview', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 32_768, maxTokens: 32_768 },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      tokenCounter(),
    );

    expect(bundle.diagnostics.budgetStatus).toBe('reply-exceeds-context');
    expect(bundle.messages.map((message) => message.content)).toEqual(['SYSCUSTOM prompt', 'LATEST']);
  });
});

describe('images in the budget', () => {
  const costs = { LATEST: 10, OLDEST: 10, RECENT: 10, SYSCUSTOM: 5 };

  it('images push the transcript over budget and the oldest image turn is trimmed', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 3000,
          maxTokens: 500,
        },
        session: buildSession(
          [imageMessage('m1', 'OLDEST'), imageMessage('m2', 'RECENT'), imageMessage('m3', 'LATEST')],
          'SYSCUSTOM prompt',
        ),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages).toEqual([
      { content: 'SYSCUSTOM prompt', role: 'system' },
      { attachmentIds: ['m2-1.png'], content: 'RECENT', role: 'user' },
      { attachmentIds: ['m3-1.png'], content: 'LATEST', role: 'user' },
    ]);
    expect(bundle.diagnostics).toMatchObject({
      budgetStatus: 'trimmed',
      imageTokens: 2048,
      tokenEstimate: { finalTotal: 2073, system: 5, transcriptAfterTrim: 2068, transcriptBeforeTrim: 3095 },
      trimmedMessageIds: ['m1'],
    });
  });

  it('charges every image of the last message, so its images alone can exceed the budget', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 3000, maxTokens: 500 },
        session: buildSession([userMessage('m1', 'OLDEST'), imageMessage('m2', '', 3)]),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.messages).toEqual([
      { attachmentIds: ['m2-1.png', 'm2-2.png', 'm2-3.png'], content: '', role: 'user' },
    ]);
    expect(bundle.diagnostics).toMatchObject({
      budgetStatus: 'system-exceeds-budget',
      imageTokens: 3072,
      tokenEstimate: { finalTotal: 3073, promptBudget: 2500 },
    });
  });

  it.each([
    ['kept', 32_768, 'fits'],
    ['trimmed', 1500, 'trimmed'],
  ] as const)('image tokens make the count approximate when the image turn is %s', async (_label, maxContextLength, budgetStatus) => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength,
          maxTokens: 500,
        },
        session: buildSession([imageMessage('m1', 'OLDEST'), userMessage('m2', 'LATEST')]),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(bundle.diagnostics).toMatchObject({ budgetStatus, tokenCountMethod: 'approximate' });
  });
});

function budgetOutcome({ diagnostics, messages }: ChatReplyPromptBundle) {
  return {
    contents: messages.map((message) => message.content),
    status: diagnostics.budgetStatus,
    tokenEstimate: diagnostics.tokenEstimate,
    trimmedMessageCount: diagnostics.trimmedMessageCount,
    trimmedMessageIds: diagnostics.trimmedMessageIds,
  };
}

describe('the whole budget outcome', () => {
  const costs = { CONTINUE: 3, EARLY: 10, LATEST: 10, MIDDLE: 10, OLDEST: 10, SYSCUSTOM: 5 };
  const history = [
    userMessage('m1', 'OLDEST'),
    userMessage('m2', 'EARLY'),
    userMessage('m3', 'MIDDLE'),
    userMessage('m4', 'LATEST'),
  ];

  it('sends only the system prompt of a chat with no messages', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 25, maxTokens: 5 },
        session: buildSession([], 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['SYSCUSTOM prompt'],
      status: 'fits',
      tokenEstimate: {
        finalTotal: 5,
        promptBudget: 20,
        replyReservation: 5,
        system: 5,
        transcriptAfterTrim: 0,
        transcriptBeforeTrim: 0,
        worldNotes: 0,
      },
      trimmedMessageCount: 0,
      trimmedMessageIds: [],
    });
  });

  it('keeps an instruction that alone exceeds the budget of a chat with no messages, as for a first message', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 25, maxTokens: 23 },
        session: buildSession([]),
        settings,
        trailingUserInstruction: 'CONTINUE the reply.',
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['CONTINUE the reply.'],
      status: 'system-exceeds-budget',
      tokenEstimate: {
        finalTotal: 3,
        promptBudget: 2,
        replyReservation: 23,
        system: 0,
        transcriptAfterTrim: 3,
        transcriptBeforeTrim: 3,
        worldNotes: 0,
      },
      trimmedMessageCount: 0,
      trimmedMessageIds: [],
    });
  });

  it.each([
    ['trim_start', ['SYSCUSTOM prompt', 'EARLY', 'MIDDLE', 'LATEST'], ['m1']],
    ['trim_middle', ['SYSCUSTOM prompt', 'OLDEST', 'MIDDLE', 'LATEST'], ['m2']],
  ] as const)('trims with %s and reports the same totals', async (contextTrimStrategy, contents, trimmedMessageIds) => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, contextTrimStrategy, maxContextLength: 45, maxTokens: 5 },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents,
      status: 'trimmed',
      tokenEstimate: {
        finalTotal: 35,
        promptBudget: 40,
        replyReservation: 5,
        system: 5,
        transcriptAfterTrim: 30,
        transcriptBeforeTrim: 40,
        worldNotes: 0,
      },
      trimmedMessageCount: 1,
      trimmedMessageIds,
    });
  });

  it.each([
    'trim_start',
    'trim_middle',
  ] as const)('keeps only the fixed parts with %s when the last message alone exceeds the budget', async (contextTrimStrategy) => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, contextTrimStrategy, maxContextLength: 45, maxTokens: 5 },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({ ...costs, LATEST: 100 }),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['SYSCUSTOM prompt', 'LATEST'],
      status: 'system-exceeds-budget',
      tokenEstimate: {
        finalTotal: 105,
        promptBudget: 40,
        replyReservation: 5,
        system: 5,
        transcriptAfterTrim: 100,
        transcriptBeforeTrim: 109,
        worldNotes: 0,
      },
      trimmedMessageCount: 3,
      trimmedMessageIds: ['m1', 'm2', 'm3'],
    });
  });

  it('keeps everything, an instruction included, estimates it, and budgets nothing when the context is 0, even under a reply limit', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 0, maxTokens: 512 },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        trailingUserInstruction: 'CONTINUE the reply.',
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['SYSCUSTOM prompt', 'OLDEST', 'EARLY', 'MIDDLE', 'LATEST', 'CONTINUE the reply.'],
      status: 'unlimited',
      tokenEstimate: {
        finalTotal: 24,
        promptBudget: 0,
        replyReservation: 0,
        system: 6,
        transcriptAfterTrim: 18,
        transcriptBeforeTrim: 18,
        worldNotes: 0,
      },
      trimmedMessageCount: 0,
      trimmedMessageIds: [],
    });
    expect(bundle.diagnostics.tokenCountMethod).toBe('approximate');
  });

  it('keeps the last message and the instruction after it, with no prompt budget, when the reply limit fills the context', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: { ...defaultSamplerPreset, maxContextLength: 45, maxTokens: 50 },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        trailingUserInstruction: 'CONTINUE the reply.',
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter(costs),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['SYSCUSTOM prompt', 'LATEST', 'CONTINUE the reply.'],
      status: 'reply-exceeds-context',
      tokenEstimate: {
        finalTotal: 18,
        promptBudget: 0,
        replyReservation: 50,
        system: 5,
        transcriptAfterTrim: 13,
        transcriptBeforeTrim: 22,
        worldNotes: 0,
      },
      trimmedMessageCount: 3,
      trimmedMessageIds: ['m1', 'm2', 'm3'],
    });
    expect(bundle.diagnostics.tokenCountMethod).toBe('exact');
  });

  it('leaves the history one token when the system prompt takes the whole budget and the last message costs nothing', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 45,
          maxTokens: 5,
        },
        session: buildSession(history, 'SYSCUSTOM prompt'),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({ EARLY: 1, LATEST: 0, MIDDLE: 1, OLDEST: 1, SYSCUSTOM: 40 }),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: ['SYSCUSTOM prompt', 'MIDDLE', 'LATEST'],
      status: 'trimmed',
      tokenEstimate: {
        finalTotal: 41,
        promptBudget: 40,
        replyReservation: 5,
        system: 40,
        transcriptAfterTrim: 1,
        transcriptBeforeTrim: 3,
        worldNotes: 0,
      },
      trimmedMessageCount: 2,
      trimmedMessageIds: ['m1', 'm2'],
    });
  });

  it('charges the world notes once, as a share of the system tokens, when their weight trims the history', async () => {
    const bundle = await buildChatReplyPromptBundleWithTokenCounter(
      {
        samplerPreset: {
          ...defaultSamplerPreset,
          contextTrimStrategy: 'trim_start',
          maxContextLength: 45,
          maxTokens: 5,
        },
        session: chatSessionFixture({
          messages: history,
          systemPrompt: 'SYSCUSTOM prompt',
          worldNotes: enabledWorldNotes({ text: 'Остров.' }),
        }),
        settings,
        subject: { mode: 'plain' },
      },
      buildFakeTokenCounter({ ...costs, SYSCUSTOM: 25, 'World notes': 20 }),
    );

    expect(budgetOutcome(bundle)).toEqual({
      contents: [expect.stringContaining('Остров.'), 'LATEST'],
      status: 'trimmed',
      tokenEstimate: {
        finalTotal: 35,
        promptBudget: 40,
        replyReservation: 5,
        system: 25,
        transcriptAfterTrim: 10,
        transcriptBeforeTrim: 40,
        worldNotes: 20,
      },
      trimmedMessageCount: 3,
      trimmedMessageIds: ['m1', 'm2', 'm3'],
    });
  });
});
