import type { LogPort } from '../../../platform/logging/log-port.js';
import type { TokenCounter, TokenCountResult } from '../../prompting/index.js';
import type { TokenizeTarget } from '../../providers/index.js';

export interface TargetedTokenCounter {
  countTokens(texts: string[], target: TokenizeTarget | null): Promise<TokenCountResult>;
}

export interface BindTokenizeTargetDependencies {
  readonly counter: TargetedTokenCounter;
  readonly log: LogPort;
  readonly resolveTarget: () => Promise<TokenizeTarget | null>;
}

export function bindTokenizeTarget({ counter, log, resolveTarget }: BindTokenizeTargetDependencies): TokenCounter {
  async function findTarget(): Promise<TokenizeTarget | null> {
    try {
      return await resolveTarget();
    } catch (error) {
      log.warn({ err: error }, 'Tokenize target unavailable; counting tokens approximately');

      return null;
    }
  }

  return { countTokens: async (texts) => counter.countTokens(texts, await findTarget()) };
}
