import { describe, expect, it } from 'vitest';

import { findUncountedParts, type PartialCountPart } from './find-uncounted-parts.js';
import { type ContextBudgetSettings, planContextBudget } from './plan-context-budget.js';
import type { BudgetedPart, PromptPartKind } from './prompt-sections.js';

const TRIM_STRATEGIES = ['trim_start', 'trim_middle'] as const;

function counted(kind: PromptPartKind, tokens: number): PartialCountPart {
  return { counted: true, kind, tokens };
}

function uncounted(kind: PromptPartKind, leastTokens = 0): PartialCountPart {
  return { counted: false, kind, tokens: leastTokens };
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

function countReachable(full: readonly BudgetedPart[], settings: ContextBudgetSettings, limit: number) {
  const asked = new Set<number>();
  let partial = full.map(({ kind }) => uncounted(kind));
  let window = findUncountedParts(partial, settings, limit);

  while (window.length > 0) {
    for (const index of window) {
      asked.add(index);
    }
    partial = full.map(({ kind, tokens }, index) => (asked.has(index) ? counted(kind, tokens) : uncounted(kind)));
    window = findUncountedParts(partial, settings, limit);
  }

  return partial;
}

function historyOf(costs: readonly number[]): BudgetedPart[] {
  return costs.map((tokens) => ({ kind: 'transcript', tokens }));
}

describe('findUncountedParts', () => {
  it('asks for the system message and the pinned tail before any history', () => {
    const parts = [uncounted('system'), uncounted('transcript'), uncounted('transcript'), uncounted('instruction')];

    expect(findUncountedParts(parts, promptBudgetOf(100), 64)).toEqual([0, 2, 3]);
  });

  it('asks for the history from the latest message back with trim_start', () => {
    const parts = [counted('system', 5), ...Array.from({ length: 4 }, () => uncounted('transcript'))];
    parts[4] = counted('transcript', 5);

    expect(findUncountedParts(parts, promptBudgetOf(100), 2)).toEqual([3, 2]);
  });

  it('asks for the opening and the latest messages in turn with trim_middle', () => {
    const parts = [...Array.from({ length: 5 }, () => uncounted('transcript')), counted('transcript', 5)];

    expect(findUncountedParts(parts, promptBudgetOf(100, { contextTrimStrategy: 'trim_middle' }), 3)).toEqual([
      0, 4, 1,
    ]);
  });

  it('asks past a history that fits by exactly 0 tokens, because an empty message may still fit', () => {
    const parts = [uncounted('transcript'), counted('transcript', 60), counted('transcript', 40)];

    expect(findUncountedParts(parts, promptBudgetOf(100), 64)).toEqual([0]);
    expect(findUncountedParts(parts, promptBudgetOf(99), 64)).toEqual([]);
  });

  it('does not ask for a message whose images alone do not fit', () => {
    const parts = [uncounted('transcript', 2048), uncounted('transcript', 1024), counted('transcript', 10)];

    expect(findUncountedParts(parts, promptBudgetOf(1500), 64)).toEqual([1]);
    expect(findUncountedParts(parts, promptBudgetOf(1000), 64)).toEqual([]);
  });

  it('asks only for the fixed parts when the reply limit leaves no budget', () => {
    const settings = promptBudgetOf(0, { maxContextLength: 40, maxTokens: 40 });

    expect(findUncountedParts([uncounted('transcript'), uncounted('transcript')], settings, 64)).toEqual([1]);
    expect(findUncountedParts([uncounted('transcript'), counted('transcript', 1)], settings, 64)).toEqual([]);
  });

  it('asks for no history once the fixed parts exceed the budget', () => {
    const parts = [counted('system', 90), uncounted('transcript'), counted('transcript', 11)];

    expect(findUncountedParts(parts, promptBudgetOf(100), 64)).toEqual([]);
  });

  it('asks for nothing without a window, where every message is kept whatever it costs', () => {
    expect(
      findUncountedParts(
        [uncounted('system'), uncounted('transcript')],
        promptBudgetOf(0, { maxContextLength: 0 }),
        64,
      ),
    ).toEqual([]);
  });

  it.each(
    TRIM_STRATEGIES,
  )('decides like a full count with %s, whatever the messages it did not ask for cost', (contextTrimStrategy) => {
    const costs = [30, 0, 7, 500, 12, 0, 0, 45, 3, 80, 1, 0, 25, 9, 60, 2, 0, 14];
    const full: BudgetedPart[] = [
      { kind: 'system', tokens: 11 },
      ...historyOf(costs),
      { kind: 'instruction', tokens: 4 },
    ];

    for (let promptBudget = 20; promptBudget <= 820; promptBudget += 1) {
      const settings = promptBudgetOf(promptBudget, { contextTrimStrategy });
      const expected = planContextBudget(full, settings);
      const partial = countReachable(full, settings, 3);

      for (const unknownCost of [0, 1, 10_000]) {
        const plan = planContextBudget(
          partial.map((part) => (part.counted ? part : { ...part, tokens: unknownCost })),
          settings,
        );

        expect(plan).toEqual({
          ...expected,
          estimate: { ...expected.estimate, transcriptBeforeTrim: plan.estimate.transcriptBeforeTrim },
        });
      }
    }
  });
});
