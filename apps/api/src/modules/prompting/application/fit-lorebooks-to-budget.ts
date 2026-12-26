import {
  chooseLorebookEntries,
  listChargedLorebookTexts,
  lorebookCharge,
  type TriggeredLorebook,
} from '@immersion/domain/prompting';

import { EXACT_COUNT_LIMIT } from './token-count-limits.js';
import { heuristicTokenCounter, type TokenCounter, type TokenCountOptions } from './token-counter.js';

const MOST_WIDENING_PASSES = 4;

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

  const chooseWithin = (tokens: number): readonly TriggeredLorebook[] =>
    chooseLorebookEntries(lorebooks, { tokens, tokensOf });
  const takeUnusedRoom = async (fitting: readonly TriggeredLorebook[], fittingTokens: number) => {
    let kept = fitting;
    let unused = systemBudget - fittingTokens;

    for (let pass = 0; pass < MOST_WIDENING_PASSES && unused > 0; pass += 1) {
      const wider = chooseWithin(lorebookCharge(kept, tokensOf) + unused);

      if (systemTextOf(wider) === systemTextOf(kept)) {
        break;
      }

      const unusedByWider = systemBudget - (await countSystem(wider));

      if (unusedByWider < 0) {
        break;
      }

      kept = wider;
      unused = unusedByWider;
    }

    return kept;
  };

  for (let correction = 1; ; correction *= 2) {
    const chosen = chooseWithin(room);

    if (chosen.length === 0) {
      return { isExact, lorebooks: chosen };
    }

    const chosenTokens = await countSystem(chosen);

    if (chosenTokens <= systemBudget) {
      const kept = await takeUnusedRoom(chosen, chosenTokens);

      return { isExact, lorebooks: kept };
    }

    room -= (chosenTokens - systemBudget) * correction;
  }
}
