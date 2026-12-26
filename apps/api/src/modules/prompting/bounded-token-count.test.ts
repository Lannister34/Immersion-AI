import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';
import type { SamplerPresetSummary } from '@immersion/contracts/settings';
import { planContextBudget } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import {
  buildChatReplyPromptBundleWithTokenCounter,
  type ChatReplyPromptBundle,
} from './application/build-chat-reply-prompt.js';
import type { TokenCounter } from './application/token-counter.js';

const IMAGE_TOKENS = 1024;
const REPLY_LIMIT = 100;
const MESSAGE_COUNT = 300;
const SYSTEM_PROMPT = 'Ты рассказчик.';
const INSTRUCTION = 'Продолжай.';
const ROLES = ['user', 'assistant', 'system'] as const;

function createRandom(seed: number): (limit: number) => number {
  let state = seed;

  return (limit) => {
    state = (state * 48_271) % 2_147_483_647;

    return state % limit;
  };
}

function exactTokens(text: string): number {
  const checksum = Array.from(text).reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) % 9973, 7);

  return checksum % 5 === 0 ? 0 : checksum % 90;
}

interface RecordingCounter extends TokenCounter {
  readonly countedTexts: string[];
}

function exactCounter(): RecordingCounter {
  const countedTexts: string[] = [];

  return {
    countedTexts,
    countTokens: async (texts) => {
      countedTexts.push(...texts);

      return { counts: texts.map(exactTokens), method: 'exact' };
    },
  };
}

function generateTranscript(seed: number, { withImages }: { withImages: boolean }): ChatMessageDto[] {
  const random = createRandom(seed);

  return Array.from({ length: MESSAGE_COUNT }, (_, index) => {
    const isEmpty = random(12) === 0;
    const imageCount = withImages && random(25) === 0 ? 1 + random(2) : 0;

    return {
      attachments: Array.from({ length: imageCount }, (_unused, image) => ({
        id: `${index}-${image}.png`,
        mimeType: 'image/png' as const,
        url: `/api/chats/chat-1/attachments/${index}-${image}.png`,
      })),
      content: isEmpty ? '' : `Реплика ${index} ${'я'.repeat(random(200))}`,
      createdAt: '2026-01-01T00:00:00.000Z',
      id: `m${index}`,
      reasoning: null,
      role: ROLES[random(20) === 0 ? 2 : index % 2] ?? 'user',
      stoppedAtTokenLimit: false,
    };
  });
}

interface FullCount {
  readonly historyCosts: number[];
  readonly fixedTokens: number;
  plan(preset: SamplerPresetSummary): ReturnType<typeof planContextBudget> & { trimmedMessageIds: string[] };
}

function countInFull(messages: readonly ChatMessageDto[]): FullCount {
  const sent = messages.filter(({ attachments, content }) => content.length > 0 || attachments.length > 0);
  const costs = sent.map(
    ({ attachments, content, role }) => exactTokens(`${role}\n${content}`) + attachments.length * IMAGE_TOKENS,
  );
  const systemTokens = exactTokens(`system\n${SYSTEM_PROMPT}`);
  const instructionTokens = exactTokens(`user\n${INSTRUCTION}`);

  return {
    fixedTokens: systemTokens + (costs.at(-1) ?? 0) + instructionTokens,
    historyCosts: costs.slice(0, -1),
    plan(preset) {
      const plan = planContextBudget(
        [
          { kind: 'system', tokens: systemTokens },
          ...costs.map((tokens) => ({ kind: 'transcript' as const, tokens })),
          { kind: 'instruction', tokens: instructionTokens },
        ],
        { ...preset, serverContextSize: null },
      );
      const kept = new Set(plan.keptIndexes);

      return { ...plan, trimmedMessageIds: sent.filter((_, index) => !kept.has(index + 1)).map(({ id }) => id) };
    },
  };
}

function sessionOf(messages: ChatMessageDto[]): ChatSessionDto {
  return chatSessionFixture({ messages, systemPrompt: SYSTEM_PROMPT });
}

function presetWithPromptBudget(
  promptBudget: number,
  contextTrimStrategy: SamplerPresetSummary['contextTrimStrategy'],
): SamplerPresetSummary {
  return samplerPresetFixture({
    contextTrimStrategy,
    maxContextLength: promptBudget + REPLY_LIMIT,
    maxTokens: REPLY_LIMIT,
  });
}

function buildBounded(
  session: ChatSessionDto,
  samplerPreset: SamplerPresetSummary,
  counter: TokenCounter,
): Promise<ChatReplyPromptBundle> {
  return buildChatReplyPromptBundleWithTokenCounter(
    {
      samplerPreset,
      session,
      settings: settingsOverviewFixture(),
      trailingUserInstruction: INSTRUCTION,
      subject: { mode: 'plain' },
    },
    counter,
  );
}

function decisionOf({ diagnostics }: ChatReplyPromptBundle) {
  const { finalTotal, promptBudget, replyReservation, system, transcriptAfterTrim } = diagnostics.tokenEstimate;

  return {
    estimate: { finalTotal, promptBudget, replyReservation, system, transcriptAfterTrim },
    status: diagnostics.budgetStatus,
    trimmedMessageIds: diagnostics.trimmedMessageIds,
  };
}

function expectedDecisionOf({ estimate, status, trimmedMessageIds }: ReturnType<FullCount['plan']>) {
  const { finalTotal, promptBudget, replyReservation, system, transcriptAfterTrim } = estimate;

  return {
    estimate: { finalTotal, promptBudget, replyReservation, system, transcriptAfterTrim },
    status,
    trimmedMessageIds,
  };
}

function budgetsAround({ fixedTokens, historyCosts }: FullCount): number[] {
  const latestFirst = historyCosts.toReversed();
  const exactFits = [0, 1, 2, 63, 64, 65, 128, 200].map(
    (keptCount) => fixedTokens + latestFirst.slice(0, keptCount).reduce((sum, cost) => sum + cost, 0),
  );

  return exactFits.flatMap((exactFit) => [exactFit - 1, exactFit, exactFit + 1]).filter((budget) => budget > 0);
}

describe.each(['trim_start', 'trim_middle'] as const)('a bounded token count with %s', (strategy) => {
  it.each([
    { seed: 11, withImages: false },
    { seed: 4_207, withImages: false },
    { seed: 90_001, withImages: true },
    { seed: 777_777, withImages: true },
  ])('keeps, refuses and totals exactly what a full count does: $seed, images $withImages', async ({
    seed,
    withImages,
  }) => {
    const messages = generateTranscript(seed, { withImages });
    const full = countInFull(messages);
    const statuses = new Set<string>();

    for (const promptBudget of [...budgetsAround(full), 1_000_000]) {
      const preset = presetWithPromptBudget(promptBudget, strategy);
      const expected = full.plan(preset);

      const bundle = await buildBounded(sessionOf(messages), preset, exactCounter());

      expect(decisionOf(bundle)).toEqual(expectedDecisionOf(expected));
      expect(bundle.diagnostics.tokenCountMethod).toBe(withImages ? 'approximate' : 'exact');
      statuses.add(expected.status);
    }

    expect(statuses).toEqual(new Set(['fits', 'system-exceeds-budget', 'trimmed']));
  });

  it.each([
    REPLY_LIMIT,
    REPLY_LIMIT - 1,
  ])('keeps what a full count does when the reply limit fills a context of %i', async (maxContextLength) => {
    const messages = generateTranscript(11, { withImages: false });
    const preset = { ...presetWithPromptBudget(0, strategy), maxContextLength };

    const bundle = await buildBounded(sessionOf(messages), preset, exactCounter());

    expect(bundle.diagnostics.budgetStatus).toBe('reply-exceeds-context');
    expect(decisionOf(bundle)).toEqual(expectedDecisionOf(countInFull(messages).plan(preset)));
    expect(bundle.diagnostics.tokenCountMethod).toBe('exact');
  });

  it('keeps a message that fits by exactly 0 tokens and drops it one token short', async () => {
    const messages = generateTranscript(31, { withImages: false }).filter(
      ({ content, role }) => exactTokens(`${role}\n${content}`) > 0,
    );
    const { fixedTokens, historyCosts } = countInFull(messages);
    const firstTaken = strategy === 'trim_start' ? historyCosts.at(-1) : historyCosts[0];
    const exactFit = fixedTokens + (firstTaken ?? 0);

    const fitting = await buildBounded(sessionOf(messages), presetWithPromptBudget(exactFit, strategy), exactCounter());
    const short = await buildBounded(
      sessionOf(messages),
      presetWithPromptBudget(exactFit - 1, strategy),
      exactCounter(),
    );

    expect(fitting.diagnostics.tokenEstimate.finalTotal).toBe(exactFit);
    expect(short.diagnostics.trimmedMessageIds).toContain(
      strategy === 'trim_start' ? messages.at(-2)?.id : messages[0]?.id,
    );
    expect(fitting.diagnostics.trimmedMessageIds).not.toContain(
      strategy === 'trim_start' ? messages.at(-2)?.id : messages[0]?.id,
    );
  });

  it('asks the tokenizer for a part of a long transcript only', async () => {
    const messages = generateTranscript(5, { withImages: false });
    const counter = exactCounter();

    const { diagnostics } = await buildBounded(sessionOf(messages), presetWithPromptBudget(1500, strategy), counter);

    expect(diagnostics).toMatchObject({ budgetStatus: 'trimmed', tokenCountMethod: 'exact' });
    expect(counter.countedTexts.length).toBeLessThan(150);
  });
});
