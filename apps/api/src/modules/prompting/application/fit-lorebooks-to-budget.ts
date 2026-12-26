import { chooseLorebookEntries, listChargedLorebookTexts, type TriggeredLorebook } from '@immersion/domain/prompting';

import { EXACT_COUNT_LIMIT } from './token-count-limits.js';
import { heuristicTokenCounter, type TokenCounter, type TokenCountOptions } from './token-counter.js';

export interface LorebookFitInput {
  readonly lorebooks: readonly TriggeredLorebook[];
  readonly systemBudget: number;
  systemTextOf(lorebooks: readonly TriggeredLorebook[]): string;
}

export interface LorebookFit {
  readonly isExact: boolean;
  readonly lorebooks: readonly TriggeredLorebook[];
}

export async function fitLorebooksToBudget(
  { lorebooks, systemBudget, systemTextOf }: LorebookFitInput,
  tokenCounter: TokenCounter,
  options: TokenCountOptions = {},
): Promise<LorebookFit> {
  const chargedTexts = listChargedLorebookTexts(lorebooks);
  const counter = chargedTexts.length > EXACT_COUNT_LIMIT ? heuristicTokenCounter : tokenCounter;
  let isExact = true;
  const count = async (texts: string[]): Promise<number[]> => {
    const { counts, method } = await counter.countTokens(texts, options);
    isExact &&= method === 'exact';

    return counts;
  };
  const countSystem = async (kept: readonly TriggeredLorebook[]): Promise<number> =>
    (await count([systemTextOf(kept)])).reduce((total, tokens) => total + tokens, 0);

  let room = systemBudget - (await countSystem([]));

  if (room <= 0) {
    return { isExact, lorebooks: [] };
  }

  const charges = await count(chargedTexts);
  const chargeByText = new Map(chargedTexts.map((text, index) => [text, charges[index] ?? 0]));
  const tokensOf = (chargedText: string): number => chargeByText.get(chargedText) ?? 0;

  for (let correction = 1; ; correction *= 2) {
    const kept = chooseLorebookEntries(lorebooks, { tokens: room, tokensOf });
    const excess = kept.length === 0 ? 0 : (await countSystem(kept)) - systemBudget;

    if (excess <= 0) {
      return { isExact, lorebooks: kept };
    }

    room -= excess * correction;
  }
}
