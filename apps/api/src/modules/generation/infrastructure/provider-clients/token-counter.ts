import { createHash } from 'node:crypto';

import type { Clock } from '../../../../platform/clock/clock.js';
import { mapWithConcurrency } from '../../../../platform/concurrency/map-with-concurrency.js';
import { createSharedOperations } from '../../../../platform/concurrency/shared-operations.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import {
  countTokensHeuristic,
  EXACT_COUNT_LIMIT,
  type TokenCountOptions,
  type TokenCountResult,
} from '../../../prompting/index.js';
import type { TokenizeTarget } from '../../../providers/index.js';
import { TokenCountCache } from './token-count-cache.js';
import { TOKENIZE_DIALECTS, type TokenizeDialectKind } from './tokenize-dialects.js';

const ABSENT_RETRY_MS = 60_000;
const MAX_CONCURRENT_TOKENIZE_REQUESTS = 4;
const MAX_CACHED_COUNTS = 2 * EXACT_COUNT_LIMIT;

type TokenizeCapability = { kind: TokenizeDialectKind } | { kind: 'absent'; retryAtMs: number };

export interface ProviderTokenCounterDependencies {
  readonly httpFetch: HttpFetch;
  readonly clock: Clock;
}

function countKey({ baseUrl, model }: TokenizeTarget, kind: TokenizeDialectKind, text: string): string {
  return createHash('sha1').update([baseUrl, model, kind, text].join('\u0000')).digest('base64');
}

export class ProviderTokenCounter {
  private readonly capabilities = new Map<string, TokenizeCapability>();
  private readonly countCache = new TokenCountCache(MAX_CACHED_COUNTS);
  private readonly requests = createSharedOperations<string, number | null>();
  private readonly httpFetch: HttpFetch;
  private readonly clock: Clock;

  constructor(dependencies: ProviderTokenCounterDependencies) {
    this.httpFetch = dependencies.httpFetch;
    this.clock = dependencies.clock;
  }

  async countTokens(
    texts: string[],
    target: TokenizeTarget | null,
    { signal }: TokenCountOptions = {},
  ): Promise<TokenCountResult> {
    if (!target) {
      return countTokensHeuristic(texts);
    }

    const kind = await this.resolveCapability(target, signal);

    if (kind === null) {
      return countTokensHeuristic(texts);
    }

    try {
      const counts = await mapWithConcurrency(
        texts,
        MAX_CONCURRENT_TOKENIZE_REQUESTS,
        (text) => this.countText(target, kind, text, signal),
        { signal },
      );

      return { counts, method: 'exact' };
    } catch {
      signal?.throwIfAborted();
      this.markAbsent(target.baseUrl);

      return countTokensHeuristic(texts);
    }
  }

  private async resolveCapability(
    target: TokenizeTarget,
    signal: AbortSignal | undefined,
  ): Promise<TokenizeDialectKind | null> {
    const cached = this.capabilities.get(target.baseUrl);

    if (cached) {
      if (cached.kind !== 'absent') {
        return cached.kind;
      }

      if (this.nowMs() < cached.retryAtMs) {
        return null;
      }
    }

    const detected = await this.detectCapability(target, signal);

    if (detected === null) {
      this.markAbsent(target.baseUrl);

      return null;
    }

    this.capabilities.set(target.baseUrl, { kind: detected });

    return detected;
  }

  private async detectCapability(
    target: TokenizeTarget,
    signal: AbortSignal | undefined,
  ): Promise<TokenizeDialectKind | null> {
    for (const kind of ['llama', 'kobold'] as const) {
      const probeCount = await this.requestCount(target, kind, '', signal).catch(() => null);
      signal?.throwIfAborted();

      if (probeCount !== null) {
        return kind;
      }
    }

    return null;
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }

  private markAbsent(baseUrl: string) {
    this.capabilities.set(baseUrl, { kind: 'absent', retryAtMs: this.nowMs() + ABSENT_RETRY_MS });
  }

  private async countText(
    target: TokenizeTarget,
    kind: TokenizeDialectKind,
    text: string,
    signal: AbortSignal | undefined,
  ): Promise<number> {
    const cachedCount = this.countCache.get(countKey(target, kind, text));

    if (cachedCount !== undefined) {
      return cachedCount;
    }

    const count = await this.requestCount(target, kind, text, signal);

    if (count === null) {
      throw new Error(`Tokenize request failed for ${target.baseUrl}`);
    }

    return count;
  }

  private requestCount(
    target: TokenizeTarget,
    kind: TokenizeDialectKind,
    text: string,
    signal: AbortSignal | undefined,
  ): Promise<number | null> {
    const key = countKey(target, kind, text);

    return this.requests.join(
      key,
      async (requestSignal) => {
        const count = await TOKENIZE_DIALECTS[kind]({
          baseUrl: target.baseUrl,
          httpFetch: this.httpFetch,
          signal: requestSignal,
          text,
        });

        if (count !== null) {
          this.countCache.set(key, count);
        }

        return count;
      },
      signal,
    );
  }
}
