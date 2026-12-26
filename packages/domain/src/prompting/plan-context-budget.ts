import { computePromptBudget, type PromptBudget, type PromptBudgetSettings } from './context-budget.js';
import {
  type BudgetedPart,
  type IndexedPart,
  type PromptSections,
  resolveHistoryBudget,
  splitPromptSections,
  sumPartTokens,
} from './prompt-sections.js';
import { type PromptContextTrimStrategy, trimTranscript } from './trim-transcript.js';

export type ContextBudgetStatus = 'fits' | 'reply-exceeds-context' | 'system-exceeds-budget' | 'trimmed' | 'unlimited';

export interface ContextBudgetSettings extends PromptBudgetSettings {
  contextTrimStrategy: PromptContextTrimStrategy;
}

export interface ContextBudgetEstimate {
  finalTotal: number;
  promptBudget: number;
  replyReservation: number;
  system: number;
  transcriptAfterTrim: number;
  transcriptBeforeTrim: number;
}

export interface ContextBudgetPlan {
  estimate: ContextBudgetEstimate;
  keptIndexes: number[];
  status: ContextBudgetStatus;
}

interface HistoryChoice {
  kept: IndexedPart<BudgetedPart>[];
  status: ContextBudgetStatus;
}

function chooseHistory(
  sections: PromptSections<BudgetedPart>,
  budget: PromptBudget,
  strategy: PromptContextTrimStrategy,
  droppedLorebookEntryCount: number,
): HistoryChoice {
  const { history, pinnedTail } = sections;

  if (budget.kind === 'unbounded') {
    return { kept: history, status: 'unlimited' };
  }

  if (budget.kind === 'reply-exceeds-context') {
    return { kept: pinnedTail, status: 'reply-exceeds-context' };
  }

  const historyBudget = resolveHistoryBudget(sections, budget.promptBudget);

  if (historyBudget === null) {
    return { kept: pinnedTail, status: 'system-exceeds-budget' };
  }

  const keptPositions = new Set(
    trimTranscript(
      history.map(({ part }) => part.tokens),
      historyBudget,
      { pinnedTailCount: pinnedTail.length, strategy },
    ),
  );
  const kept = history.filter((_, position) => keptPositions.has(position));

  const isEverythingKept = kept.length === history.length && droppedLorebookEntryCount === 0;

  return { kept, status: isEverythingKept ? 'fits' : 'trimmed' };
}

function describeBudget(budget: PromptBudget): Pick<ContextBudgetEstimate, 'promptBudget' | 'replyReservation'> {
  switch (budget.kind) {
    case 'unbounded':
      return { promptBudget: 0, replyReservation: 0 };
    case 'reply-exceeds-context':
      return { promptBudget: 0, replyReservation: budget.maxTokens };
    case 'bounded':
      return { promptBudget: budget.promptBudget, replyReservation: budget.replyReservation };
  }
}

export function planContextBudget(
  parts: readonly BudgetedPart[],
  settings: ContextBudgetSettings,
  droppedLorebookEntryCount = 0,
): ContextBudgetPlan {
  const budget = computePromptBudget(settings);
  const sections = splitPromptSections(parts);
  const { kept, status } = chooseHistory(sections, budget, settings.contextTrimStrategy, droppedLorebookEntryCount);
  const systemTokens = sumPartTokens(sections.system);
  const keptHistoryTokens = sumPartTokens(kept);

  return {
    estimate: {
      ...describeBudget(budget),
      finalTotal: systemTokens + keptHistoryTokens,
      system: systemTokens,
      transcriptAfterTrim: keptHistoryTokens,
      transcriptBeforeTrim: sumPartTokens(sections.history),
    },
    keptIndexes: [...sections.system, ...kept].map(({ index }) => index).sort((left, right) => left - right),
    status,
  };
}
