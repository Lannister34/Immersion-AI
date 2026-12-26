import { TOKEN_COUNT_WINDOW } from './token-count-limits.js';
import type { TokenCounter, TokenCountOptions } from './token-counter.js';

export async function countTokensUntilOver(
  texts: readonly string[],
  tokenBudget: number,
  tokenCounter: TokenCounter,
  options: TokenCountOptions = {},
): Promise<number[]> {
  const counts: number[] = [];
  let total = 0;

  for (let start = 0; start < texts.length && total <= tokenBudget; start += TOKEN_COUNT_WINDOW) {
    const window = await tokenCounter.countTokens(texts.slice(start, start + TOKEN_COUNT_WINDOW), options);

    counts.push(...window.counts);
    total += window.counts.reduce((sum, count) => sum + count, 0);
  }

  return counts;
}
