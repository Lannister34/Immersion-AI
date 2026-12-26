import { describe, expect, it } from 'vitest';

import { countTokensUntilOver } from './count-tokens-until-over.js';
import type { TokenCounter } from './token-counter.js';

const TEXTS = Array.from({ length: 1000 }, (_, index) => `${index}`);

function counterOf(tokens: number, windows: string[][] = []): TokenCounter {
  return {
    countTokens: async (texts, options) => {
      options?.signal?.throwIfAborted();
      windows.push(texts);

      return { counts: texts.map(() => tokens), method: 'exact' };
    },
  };
}

describe('countTokensUntilOver', () => {
  it('counts the first texts until their total passes the budget', async () => {
    const windows: string[][] = [];

    const counts = await countTokensUntilOver(TEXTS, 100, counterOf(1, windows));

    expect(windows.flat()).toEqual(TEXTS.slice(0, 128));
    expect(counts).toHaveLength(128);
  });

  it('goes on while the total equals the budget, because an empty text may still fit', async () => {
    await expect(countTokensUntilOver(TEXTS, 64, counterOf(1))).resolves.toHaveLength(128);
    await expect(countTokensUntilOver(TEXTS, 63, counterOf(1))).resolves.toHaveLength(64);
  });

  it('counts every text when all of them fit', async () => {
    await expect(countTokensUntilOver(TEXTS, 1000, counterOf(0))).resolves.toEqual(TEXTS.map(() => 0));
    await expect(countTokensUntilOver([], 1000, counterOf(1))).resolves.toEqual([]);
  });

  it('rejects with the reason of a cancel', async () => {
    const reason = new Error('Обновление заметок прервано.');

    await expect(countTokensUntilOver(TEXTS, 1000, counterOf(1), { signal: AbortSignal.abort(reason) })).rejects.toBe(
      reason,
    );
  });
});
