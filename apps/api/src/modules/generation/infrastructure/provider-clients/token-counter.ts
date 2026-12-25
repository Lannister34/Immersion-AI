import { createHash } from 'node:crypto';

import type { ZodType } from 'zod';

import type { Clock } from '../../../../platform/clock/clock.js';
import { fetchJson } from '../../../../platform/outbound-http/fetch-json.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import { countTokensHeuristic, type TokenCounter, type TokenCountResult } from '../../../prompting/index.js';
import { KoboldTokenCountPayloadSchema } from './kobold-token-count-payload-schema.js';
import { LlamaTokenizePayloadSchema } from './llama-tokenize-payload-schema.js';

const TOKENIZE_TIMEOUT_MS = 2000;
const ABSENT_RETRY_MS = 60_000;
const MAX_CACHED_COUNTS = 4096;

type TokenizeEndpointKind = 'kobold' | 'llama';

type TokenizeCapability = { kind: TokenizeEndpointKind } | { kind: 'absent'; retryAtMs: number };

export interface TokenizeTarget {
  baseUrl: string;
  model: string | null;
}

export interface ProviderTokenCounterDependencies {
  readonly httpFetch: HttpFetch;
  readonly clock: Clock;
  readonly resolveTokenizeTarget: () => Promise<TokenizeTarget | null>;
}

function hashText(text: string): string {
  return createHash('sha1').update(text).digest('base64');
}

function postJson<T>(
  httpFetch: HttpFetch,
  url: string,
  body: Record<string, string>,
  schema: ZodType<T>,
): Promise<T | null> {
  return fetchJson(
    httpFetch,
    url,
    {
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
      timeoutMs: TOKENIZE_TIMEOUT_MS,
    },
    schema,
  );
}

async function requestTokenCount(
  httpFetch: HttpFetch,
  baseUrl: string,
  kind: TokenizeEndpointKind,
  text: string,
): Promise<number | null> {
  if (kind === 'llama') {
    const payload = await postJson(httpFetch, `${baseUrl}/tokenize`, { content: text }, LlamaTokenizePayloadSchema);

    return payload === null ? null : payload.tokens.length;
  }

  const payload = await postJson(
    httpFetch,
    `${baseUrl}/api/extra/tokencount`,
    { prompt: text },
    KoboldTokenCountPayloadSchema,
  );

  return payload === null ? null : Math.floor(payload.value);
}

export class ProviderTokenCounter implements TokenCounter {
  private readonly capabilities = new Map<string, TokenizeCapability>();
  private readonly countCache = new Map<string, number>();
  private readonly httpFetch: HttpFetch;
  private readonly clock: Clock;
  private readonly resolveTokenizeTarget: () => Promise<TokenizeTarget | null>;

  constructor(dependencies: ProviderTokenCounterDependencies) {
    this.httpFetch = dependencies.httpFetch;
    this.clock = dependencies.clock;
    this.resolveTokenizeTarget = dependencies.resolveTokenizeTarget;
  }

  async countTokens(texts: string[]): Promise<TokenCountResult> {
    const target = await this.resolveTokenizeTarget();

    if (!target) {
      return countTokensHeuristic(texts);
    }

    const kind = await this.resolveCapability(target.baseUrl);

    if (kind === null) {
      return countTokensHeuristic(texts);
    }

    try {
      const counts: number[] = [];

      for (const text of texts) {
        counts.push(await this.countText(target, kind, text));
      }

      return { counts, method: 'exact' };
    } catch {
      this.markAbsent(target.baseUrl);

      return countTokensHeuristic(texts);
    }
  }

  private async resolveCapability(baseUrl: string): Promise<TokenizeEndpointKind | null> {
    const cached = this.capabilities.get(baseUrl);

    if (cached) {
      if (cached.kind !== 'absent') {
        return cached.kind;
      }

      if (this.nowMs() < cached.retryAtMs) {
        return null;
      }
    }

    const detected = await this.detectCapability(baseUrl);

    if (detected === null) {
      this.markAbsent(baseUrl);

      return null;
    }

    this.capabilities.set(baseUrl, { kind: detected });

    return detected;
  }

  private async detectCapability(baseUrl: string): Promise<TokenizeEndpointKind | null> {
    for (const kind of ['llama', 'kobold'] as const) {
      const probeCount = await requestTokenCount(this.httpFetch, baseUrl, kind, '').catch(() => null);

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

  private async countText(target: TokenizeTarget, kind: TokenizeEndpointKind, text: string): Promise<number> {
    const { baseUrl } = target;
    const cacheKey = [baseUrl, target.model ?? '', kind, hashText(text)].join('\u0000');
    const cachedCount = this.countCache.get(cacheKey);

    if (cachedCount !== undefined) {
      this.countCache.delete(cacheKey);
      this.countCache.set(cacheKey, cachedCount);

      return cachedCount;
    }

    const count = await requestTokenCount(this.httpFetch, baseUrl, kind, text);

    if (count === null) {
      throw new Error(`Tokenize request failed for ${baseUrl}`);
    }

    if (this.countCache.size >= MAX_CACHED_COUNTS) {
      const oldestKey = this.countCache.keys().next().value;

      if (oldestKey !== undefined) {
        this.countCache.delete(oldestKey);
      }
    }

    this.countCache.set(cacheKey, count);

    return count;
  }
}
