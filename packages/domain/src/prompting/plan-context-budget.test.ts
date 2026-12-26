import { describe, expect, it } from 'vitest';

import { type ContextBudgetSettings, planContextBudget } from './plan-context-budget.js';
import type { BudgetedPart } from './prompt-sections.js';

function system(tokens: number): BudgetedPart {
  return { kind: 'system', tokens };
}

function transcript(...costs: number[]): BudgetedPart[] {
  return costs.map((tokens) => ({ kind: 'transcript', tokens }));
}

function instruction(tokens: number): BudgetedPart {
  return { kind: 'instruction', tokens };
}

function promptBudgetOf(promptBudget: number, overrides: Partial<ContextBudgetSettings> = {}): ContextBudgetSettings {
  return {
    contextTrimStrategy: 'trim_start',
    maxContextLength: promptBudget + 5,
    maxTokens: 5,
    serverContextSize: null,
    ...overrides,
  };
}

describe('planContextBudget', () => {
  it('fits and trimmed are reported', () => {
    const parts = [system(5), ...transcript(10, 10, 10)];

    expect(planContextBudget(parts, promptBudgetOf(35))).toEqual({
      estimate: {
        finalTotal: 35,
        promptBudget: 35,
        replyReservation: 5,
        system: 5,
        transcriptAfterTrim: 30,
        transcriptBeforeTrim: 30,
      },
      keptIndexes: [0, 1, 2, 3],
      status: 'fits',
    });
    expect(planContextBudget(parts, promptBudgetOf(34))).toEqual({
      estimate: {
        finalTotal: 25,
        promptBudget: 34,
        replyReservation: 5,
        system: 5,
        transcriptAfterTrim: 20,
        transcriptBeforeTrim: 30,
      },
      keptIndexes: [0, 2, 3],
      status: 'trimmed',
    });
  });

  it('a prompt that lost lorebook entries is trimmed even when all of its messages fit', () => {
    const parts = [system(5), ...transcript(10, 10)];

    expect(planContextBudget(parts, promptBudgetOf(25), 2)).toMatchObject({
      keptIndexes: [0, 1, 2],
      status: 'trimmed',
    });
    expect(planContextBudget(parts, promptBudgetOf(14), 2).status).toBe('system-exceeds-budget');
  });

  it('chooses the history by the trim strategy', () => {
    const parts = [system(5), ...transcript(10, 10, 10, 10), instruction(3)];

    expect(planContextBudget(parts, promptBudgetOf(30)).keptIndexes).toEqual([0, 3, 4, 5]);
    expect(planContextBudget(parts, promptBudgetOf(30, { contextTrimStrategy: 'trim_middle' })).keptIndexes).toEqual([
      0, 1, 4, 5,
    ]);
  });

  it('context 0 keeps every part and reports unlimited', () => {
    const parts = [system(1000), ...transcript(2000, 3000), instruction(10)];

    expect(planContextBudget(parts, promptBudgetOf(0, { maxContextLength: 0 }))).toEqual({
      estimate: {
        finalTotal: 6010,
        promptBudget: 0,
        replyReservation: 0,
        system: 1000,
        transcriptAfterTrim: 5010,
        transcriptBeforeTrim: 5010,
      },
      keptIndexes: [0, 1, 2, 3],
      status: 'unlimited',
    });
  });

  it('a context of 0 is budgeted by the window the server runs', () => {
    const plan = planContextBudget(
      [system(5), ...transcript(10, 10)],
      promptBudgetOf(0, { maxContextLength: 0, serverContextSize: 20 }),
    );

    expect(plan).toMatchObject({ estimate: { promptBudget: 15 }, keptIndexes: [0, 2], status: 'trimmed' });
  });

  it('a reply limit at or above the context reports reply-exceeds-context and keeps the fixed parts', () => {
    const parts = [system(5), ...transcript(10, 10), instruction(3)];

    for (const maxTokens of [40, 41]) {
      expect(planContextBudget(parts, promptBudgetOf(0, { maxContextLength: 40, maxTokens }))).toEqual({
        estimate: {
          finalTotal: 18,
          promptBudget: 0,
          replyReservation: maxTokens,
          system: 5,
          transcriptAfterTrim: 13,
          transcriptBeforeTrim: 23,
        },
        keptIndexes: [0, 2, 3],
        status: 'reply-exceeds-context',
      });
    }
  });

  it('a system prompt over the budget keeps the fixed parts and reports system-exceeds-budget', () => {
    expect(planContextBudget([system(50), ...transcript(1, 1), instruction(1)], promptBudgetOf(40))).toEqual({
      estimate: {
        finalTotal: 52,
        promptBudget: 40,
        replyReservation: 5,
        system: 50,
        transcriptAfterTrim: 2,
        transcriptBeforeTrim: 3,
      },
      keptIndexes: [0, 2, 3],
      status: 'system-exceeds-budget',
    });
  });

  it('counts the last message and the instruction after it against the budget before any older message', () => {
    const parts = [system(5), ...transcript(1, 30), instruction(5)];

    expect(planContextBudget(parts, promptBudgetOf(39)).status).toBe('system-exceeds-budget');
    expect(planContextBudget(parts, promptBudgetOf(40))).toMatchObject({ keptIndexes: [0, 2, 3], status: 'trimmed' });
    expect(planContextBudget(parts, promptBudgetOf(41))).toMatchObject({ keptIndexes: [0, 1, 2, 3], status: 'fits' });
  });

  it('plans a prompt without history, without a system part, or without any part', () => {
    expect(planContextBudget([system(5), instruction(3)], promptBudgetOf(8))).toMatchObject({
      keptIndexes: [0, 1],
      status: 'fits',
    });
    expect(planContextBudget([instruction(3)], promptBudgetOf(2))).toMatchObject({
      keptIndexes: [0],
      status: 'system-exceeds-budget',
    });
    expect(planContextBudget(transcript(10, 10), promptBudgetOf(10))).toMatchObject({
      keptIndexes: [1],
      status: 'trimmed',
    });
    expect(planContextBudget([], promptBudgetOf(10))).toMatchObject({
      estimate: { finalTotal: 0, promptBudget: 10 },
      keptIndexes: [],
      status: 'fits',
    });
  });
});
