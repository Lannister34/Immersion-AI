export type PromptPartKind = 'instruction' | 'system' | 'transcript';

export interface BudgetedPart {
  kind: PromptPartKind;
  tokens: number;
}

export interface IndexedPart<T extends BudgetedPart> {
  index: number;
  part: T;
}

export interface PromptSections<T extends BudgetedPart> {
  history: IndexedPart<T>[];
  pinnedTail: IndexedPart<T>[];
  system: IndexedPart<T>[];
}

export function splitPromptSections<T extends BudgetedPart>(parts: readonly T[]): PromptSections<T> {
  const indexedParts = parts.map((part, index) => ({ index, part }));
  const history = indexedParts.filter(({ part }) => part.kind !== 'system');
  const pinnedTailStart = Math.max(
    0,
    history.findLastIndex(({ part }) => part.kind === 'transcript'),
  );

  return {
    history,
    pinnedTail: history.slice(pinnedTailStart),
    system: indexedParts.filter(({ part }) => part.kind === 'system'),
  };
}

export function sumPartTokens(parts: readonly IndexedPart<BudgetedPart>[]): number {
  return parts.reduce((total, { part }) => total + part.tokens, 0);
}

export function resolveHistoryBudget(
  { pinnedTail, system }: PromptSections<BudgetedPart>,
  promptBudget: number,
): number | null {
  const systemTokens = sumPartTokens(system);

  return systemTokens + sumPartTokens(pinnedTail) > promptBudget ? null : Math.max(1, promptBudget - systemTokens);
}
