import { computePromptBudget } from './context-budget.js';
import type { ContextBudgetSettings } from './plan-context-budget.js';
import { type BudgetedPart, resolveHistoryBudget, splitPromptSections } from './prompt-sections.js';
import { takeFittingHistory } from './trim-transcript.js';

export interface PartialCountPart extends BudgetedPart {
  counted: boolean;
}

export function findUncountedParts(
  parts: readonly PartialCountPart[],
  settings: ContextBudgetSettings,
  limit: number,
): number[] {
  const budget = computePromptBudget(settings);

  if (budget.kind === 'unbounded') {
    return [];
  }

  const sections = splitPromptSections(parts);
  const uncountedFixed = [...sections.system, ...sections.pinnedTail].filter(({ part }) => !part.counted);

  if (uncountedFixed.length > 0 || budget.kind === 'reply-exceeds-context') {
    return uncountedFixed.slice(0, limit).map(({ index }) => index);
  }

  const historyBudget = resolveHistoryBudget(sections, budget.promptBudget);

  if (historyBudget === null) {
    return [];
  }

  const { history, pinnedTail } = sections;
  const uncounted: number[] = [];
  const taken = takeFittingHistory(
    history.map(({ part }) => part.tokens),
    historyBudget,
    { pinnedTailCount: pinnedTail.length, strategy: settings.contextTrimStrategy },
  );

  for (const position of taken) {
    const reached = history[position];

    if (reached !== undefined && !reached.part.counted) {
      uncounted.push(reached.index);
    }

    if (uncounted.length >= limit) {
      break;
    }
  }

  return uncounted;
}
