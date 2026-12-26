import { computePromptBudget, type PromptBudget, type PromptBudgetSettings } from './context-budget.js';
import { type PromptContextTrimStrategy, trimTranscript } from './trim-transcript.js';

export type PromptPartKind = 'instruction' | 'system' | 'transcript';

export interface BudgetedPart {
  kind: PromptPartKind;
  tokens: number;
}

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

interface IndexedPart extends BudgetedPart {
  index: number;
}

interface PromptSections {
  history: IndexedPart[];
  pinnedTail: IndexedPart[];
  system: IndexedPart[];
}

interface HistoryChoice {
  kept: IndexedPart[];
  status: ContextBudgetStatus;
}

function sumTokens(parts: readonly BudgetedPart[]): number {
  return parts.reduce((total, part) => total + part.tokens, 0);
}

function splitIntoSections(parts: readonly BudgetedPart[]): PromptSections {
  const indexedParts = parts.map((part, index) => ({ ...part, index }));
  const history = indexedParts.filter((part) => part.kind !== 'system');
  const pinnedTailStart = Math.max(
    0,
    history.findLastIndex((part) => part.kind === 'transcript'),
  );

  return {
    history,
    pinnedTail: history.slice(pinnedTailStart),
    system: indexedParts.filter((part) => part.kind === 'system'),
  };
}

function chooseHistory(
  { history, pinnedTail, system }: PromptSections,
  budget: PromptBudget,
  strategy: PromptContextTrimStrategy,
): HistoryChoice {
  if (budget.kind === 'unbounded') {
    return { kept: history, status: 'unlimited' };
  }

  if (budget.kind === 'reply-exceeds-context') {
    return { kept: pinnedTail, status: 'reply-exceeds-context' };
  }

  const systemTokens = sumTokens(system);

  if (systemTokens + sumTokens(pinnedTail) > budget.promptBudget) {
    return { kept: pinnedTail, status: 'system-exceeds-budget' };
  }

  const keptPositions = new Set(
    trimTranscript(
      history.map((part) => part.tokens),
      Math.max(1, budget.promptBudget - systemTokens),
      { pinnedTailCount: pinnedTail.length, strategy },
    ),
  );
  const kept = history.filter((_, position) => keptPositions.has(position));

  return { kept, status: kept.length < history.length ? 'trimmed' : 'fits' };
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

export function planContextBudget(parts: readonly BudgetedPart[], settings: ContextBudgetSettings): ContextBudgetPlan {
  const budget = computePromptBudget(settings);
  const sections = splitIntoSections(parts);
  const { kept, status } = chooseHistory(sections, budget, settings.contextTrimStrategy);
  const systemTokens = sumTokens(sections.system);
  const keptHistoryTokens = sumTokens(kept);

  return {
    estimate: {
      ...describeBudget(budget),
      finalTotal: systemTokens + keptHistoryTokens,
      system: systemTokens,
      transcriptAfterTrim: keptHistoryTokens,
      transcriptBeforeTrim: sumTokens(sections.history),
    },
    keptIndexes: [...sections.system, ...kept].map((part) => part.index).sort((left, right) => left - right),
    status,
  };
}
