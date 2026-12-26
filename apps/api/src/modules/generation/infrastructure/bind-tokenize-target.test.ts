import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { heuristicTokenCounter } from '../../prompting/index.js';
import type { TokenizeTarget } from '../../providers/index.js';
import { bindTokenizeTarget, type TargetedTokenCounter } from './bind-tokenize-target.js';

const FIRST: TokenizeTarget = { baseUrl: 'http://127.0.0.1:5001', model: 'Автор/Квен-7B.gguf' };
const SECOND: TokenizeTarget = { baseUrl: 'http://127.0.0.1:5002', model: 'Гемма-27B.gguf' };

function recordTargets(): { counter: TargetedTokenCounter; targets: (TokenizeTarget | null)[] } {
  const targets: (TokenizeTarget | null)[] = [];

  return {
    counter: {
      countTokens: (texts, target) => {
        targets.push(target);

        return heuristicTokenCounter.countTokens(texts);
      },
    },
    targets,
  };
}

describe('bindTokenizeTarget', () => {
  it('resolves the target on every call, so a restarted, switched or stopped server is noticed', async () => {
    const { counter, targets } = recordTargets();
    const { lines, logger } = createCapturingLogger();
    const answers = [FIRST, SECOND, null];
    const bound = bindTokenizeTarget({
      counter,
      log: logger,
      resolveTarget: () => Promise.resolve(answers.shift() ?? null),
    });

    await bound.countTokens(['Привет.']);
    await bound.countTokens(['Привет.']);
    await bound.countTokens(['Привет.']);

    expect(targets).toEqual([FIRST, SECOND, null]);
    expect(lines).toEqual([]);
  });

  it("passes the caller's signal on to the counter", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const { logger } = createCapturingLogger();
    const bound = bindTokenizeTarget({
      counter: {
        countTokens: (texts, _target, options) => {
          signals.push(options?.signal);

          return heuristicTokenCounter.countTokens(texts);
        },
      },
      log: logger,
      resolveTarget: () => Promise.resolve(FIRST),
    });
    const { signal } = new AbortController();

    await bound.countTokens(['Привет.'], { signal });

    expect(signals).toEqual([signal]);
  });

  it('logs a failed lookup and counts without a target', async () => {
    const { counter, targets } = recordTargets();
    const { lines, logger } = createCapturingLogger();
    const bound = bindTokenizeTarget({
      counter,
      log: logger,
      resolveTarget: () => Promise.reject(new Error('PID file unreadable')),
    });

    await expect(bound.countTokens(['abcdefgh'])).resolves.toEqual({ counts: [2], method: 'approximate' });

    expect(targets).toEqual([null]);
    expect(lines).toEqual([
      expect.objectContaining({
        err: expect.objectContaining({ message: 'PID file unreadable' }),
        level: 'warn',
        msg: 'Tokenize target unavailable; counting tokens approximately',
      }),
    ]);
  });
});
