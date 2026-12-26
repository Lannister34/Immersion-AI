import type { ContextBudgetSettings } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { type CountablePrompt, type CountablePromptPart, countPromptTokens } from './count-prompt-tokens.js';
import { countTokensHeuristic, type TokenCounter } from './token-counter.js';

const EXACT_TOKENS_PER_TEXT = 20;

interface RecordingCounter extends TokenCounter {
  readonly countedTexts: string[];
}

function exactCounter(tokensPerText = EXACT_TOKENS_PER_TEXT): RecordingCounter {
  const countedTexts: string[] = [];

  return {
    countedTexts,
    countTokens: async (texts) => {
      countedTexts.push(...texts);

      return { counts: texts.map(() => tokensPerText), method: 'exact' };
    },
  };
}

function transcriptPart(index: number, imageTokens = 0): CountablePromptPart {
  return { imageTokens, kind: 'transcript', text: `сообщение ${index}` };
}

function transcriptOf(messageCount: number, overrides: Partial<CountablePrompt> = {}): CountablePrompt {
  return {
    parts: Array.from({ length: messageCount }, (_, index) => transcriptPart(index)),
    worldNotesSection: null,
    ...overrides,
  };
}

function promptBudgetOf(promptBudget: number, overrides: Partial<ContextBudgetSettings> = {}): ContextBudgetSettings {
  return {
    contextTrimStrategy: 'trim_start',
    maxContextLength: promptBudget + 100,
    maxTokens: 100,
    serverContextSize: null,
    ...overrides,
  };
}

function countedIndexes({ countedTexts }: RecordingCounter): number[] {
  return countedTexts.map((text) => Number(text.split(' ')[1])).sort((left, right) => left - right);
}

function between(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
}

describe('countPromptTokens', () => {
  it('on a 5000-message transcript only messages the budget can reach are counted exactly', async () => {
    const counter = exactCounter();

    const { method, partTokens } = await countPromptTokens(transcriptOf(5000), promptBudgetOf(4000), counter);

    expect(method).toBe('exact');
    expect(countedIndexes(counter)).toEqual(between(4743, 4999));
    expect(partTokens.slice(4743)).toEqual(Array.from({ length: 257 }, () => EXACT_TOKENS_PER_TEXT));
    expect(partTokens.slice(0, 2)).toEqual(countTokensHeuristic(['сообщение 0', 'сообщение 1']).counts);
  });

  it('trim_middle counts the head and the tail', async () => {
    const counter = exactCounter();

    const { method } = await countPromptTokens(
      transcriptOf(5000),
      promptBudgetOf(1000, { contextTrimStrategy: 'trim_middle' }),
      counter,
    );

    expect(method).toBe('exact');
    expect(countedIndexes(counter)).toEqual([...between(0, 31), ...between(4967, 4999)]);
  });

  it('an unlimited context makes no tokenize requests', async () => {
    const counter = exactCounter();
    const prompt = transcriptOf(3, { worldNotesSection: 'Мир: снег.' });

    const counts = await countPromptTokens(prompt, promptBudgetOf(0, { maxContextLength: 0 }), counter);

    expect(counter.countedTexts).toEqual([]);
    expect(counts).toEqual({ method: 'approximate', partTokens: [3, 3, 3], worldNotesTokens: 3 });
  });

  it('parts beyond the limit get the heuristic', async () => {
    const counter = exactCounter(1);

    const { method, partTokens } = await countPromptTokens(transcriptOf(17_000), promptBudgetOf(1_000_000), counter);

    expect(method).toBe('approximate');
    expect(countedIndexes(counter)).toEqual(between(17_000 - 16_384, 16_999));
    expect(partTokens[17_000 - 16_384]).toBe(1);
    expect(partTokens[17_000 - 16_385]).toBe(countTokensHeuristic(['сообщение 615']).counts[0]);
  });

  it('counts the fixed parts exactly even when the reply limit leaves no budget', async () => {
    const counter = exactCounter();
    const settings = promptBudgetOf(0, { maxContextLength: 100, maxTokens: 100 });

    const { method, partTokens } = await countPromptTokens(transcriptOf(200), settings, counter);

    expect(method).toBe('exact');
    expect(countedIndexes(counter)).toEqual([199]);
    expect(partTokens[199]).toBe(EXACT_TOKENS_PER_TEXT);
  });

  it('counts the world notes section on its own, beside the system message that holds it', async () => {
    const counter = exactCounter();
    const prompt: CountablePrompt = {
      parts: [{ imageTokens: 0, kind: 'system', text: 'system Мир: снег.' }],
      worldNotesSection: 'Мир: снег.',
    };

    await expect(countPromptTokens(prompt, promptBudgetOf(100), counter)).resolves.toEqual({
      method: 'exact',
      partTokens: [EXACT_TOKENS_PER_TEXT],
      worldNotesTokens: EXACT_TOKENS_PER_TEXT,
    });
  });

  it('adds the image tokens to a counted and to an estimated message alike', async () => {
    const counter = exactCounter();
    const prompt = transcriptOf(0, { parts: [transcriptPart(0, 2048), transcriptPart(1, 1024)] });

    const { partTokens } = await countPromptTokens(prompt, promptBudgetOf(1500), counter);

    expect(countedIndexes(counter)).toEqual([1]);
    expect(partTokens).toEqual([2048 + 3, 1024 + EXACT_TOKENS_PER_TEXT]);
  });

  it('stops asking once the tokenizer fails and calls the whole count approximate', async () => {
    let calls = 0;
    const failing: TokenCounter = {
      countTokens: async (texts) => {
        calls += 1;

        return calls < 3 ? { counts: texts.map(() => 20), method: 'exact' } : countTokensHeuristic(texts);
      },
    };

    const { method } = await countPromptTokens(transcriptOf(5000), promptBudgetOf(50_000), failing);

    expect(method).toBe('approximate');
    expect(calls).toBe(3);
  });

  it('asks an approximate counter once, not once per window', async () => {
    let calls = 0;
    const approximate: TokenCounter = {
      countTokens: async (texts) => {
        calls += 1;

        return countTokensHeuristic(texts);
      },
    };

    const counts = await countPromptTokens(transcriptOf(500), promptBudgetOf(50_000), approximate);

    expect(calls).toBe(1);
    expect(counts.method).toBe('approximate');
    expect(counts.partTokens[7]).toBe(countTokensHeuristic(['сообщение 7']).counts[0]);
  });

  it('passes the cancel on and rejects with its reason', async () => {
    const controller = new AbortController();
    const reason = new Error('Клиент ушёл.');
    let calls = 0;
    const counter: TokenCounter = {
      countTokens: async (texts, options) => {
        calls += 1;
        if (calls === 3) {
          controller.abort(reason);
        }
        options?.signal?.throwIfAborted();

        return { counts: texts.map(() => 1), method: 'exact' };
      },
    };

    await expect(
      countPromptTokens(transcriptOf(5000), promptBudgetOf(50_000), counter, { signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(calls).toBe(3);
  });
});
