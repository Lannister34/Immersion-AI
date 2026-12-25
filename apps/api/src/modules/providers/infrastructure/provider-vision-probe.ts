import type { VisionSupport } from '@immersion/contracts/generation';
import type { ProviderType } from '@immersion/contracts/providers';

import type { Clock } from '../../../platform/clock/clock.js';
import { fetchJson } from '../../../platform/outbound-http/fetch-json.js';
import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import type { VisionProbe, VisionProbeTarget } from '../application/vision-probe.js';
import { providerAuthHeaders } from '../domain/provider-auth-headers.js';
import { normalizeProviderBaseUrl, resolveProviderServerRoot } from '../domain/provider-url.js';
import { type LlamaPropsPayload, LlamaPropsPayloadSchema } from './llama-props-payload-schema.js';
import {
  type LmStudioModel,
  type LmStudioModelsPayload,
  LmStudioModelsPayloadSchema,
} from './lm-studio-models-payload-schema.js';
import { visionProbeCacheKey } from './vision-probe-cache-key.js';

const PROBE_TIMEOUT_MS = 1500;
const KNOWN_TTL_MS = 60_000;
const UNKNOWN_TTL_MS = 30_000;

export interface VisionProbeDependencies {
  readonly httpFetch: HttpFetch;
  readonly clock: Clock;
}

interface CachedSupport {
  expiresAtMs: number;
  support: VisionSupport;
}

function toVisionSupport(hasVision: boolean): VisionSupport {
  return hasVision ? 'supported' : 'unsupported';
}

function readLlamaProps(payload: LlamaPropsPayload | null): VisionSupport {
  return payload === null ? 'unknown' : toVisionSupport(payload.modalities.vision);
}

const TEXT_ONLY_MODEL_PATTERNS = [/^claude-2/u, /^claude-instant/u, /^gpt-3\.5/u, /^text-/u, /^davinci/u, /^babbage/u];

function readCloudModelSupport(provider: ProviderType, model: string | null): VisionSupport {
  if (provider !== 'anthropic' && provider !== 'openai') {
    return 'unknown';
  }

  if (!model) {
    return 'unknown';
  }

  return TEXT_ONLY_MODEL_PATTERNS.some((pattern) => pattern.test(model)) ? 'unsupported' : 'supported';
}

function matchesModel(entry: LmStudioModel, model: string | null): boolean {
  return !model || entry.key === model || entry.id === model;
}

function readLmStudioModels(payload: LmStudioModelsPayload | null, model: string | null): VisionSupport {
  const entries = payload?.models ?? payload?.data ?? [];
  const entry = entries.find((candidate) => candidate !== null && matchesModel(candidate, model));

  if (entry?.capabilities) {
    return toVisionSupport(entry.capabilities.vision);
  }

  return entry?.type === undefined ? 'unknown' : toVisionSupport(entry.type === 'vlm');
}

export class ProviderVisionProbe implements VisionProbe {
  private readonly cache = new Map<string, CachedSupport>();
  private readonly httpFetch: HttpFetch;
  private readonly clock: Clock;

  constructor(dependencies: VisionProbeDependencies) {
    this.httpFetch = dependencies.httpFetch;
    this.clock = dependencies.clock;
  }

  async getVisionSupport(target: VisionProbeTarget): Promise<VisionSupport> {
    const cacheKey = visionProbeCacheKey(target);
    const cached = this.cache.get(cacheKey);

    if (cached && this.nowMs() < cached.expiresAtMs) {
      return cached.support;
    }

    const support = await this.detect(target);
    const ttl = support === 'unknown' ? UNKNOWN_TTL_MS : KNOWN_TTL_MS;
    this.cache.set(cacheKey, { expiresAtMs: this.nowMs() + ttl, support });

    return support;
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }

  private async detect(target: VisionProbeTarget): Promise<VisionSupport> {
    if (target.provider) {
      const cloudSupport = readCloudModelSupport(target.provider, target.model);

      if (cloudSupport !== 'unknown') {
        return cloudSupport;
      }
    }

    const baseUrl = normalizeProviderBaseUrl(target.baseUrl);

    if (baseUrl === null) {
      return 'unknown';
    }

    const serverRoot = resolveProviderServerRoot(baseUrl);
    const init = {
      headers: { ...providerAuthHeaders[target.apiKind](target.apiKey), Accept: 'application/json' },
      timeoutMs: PROBE_TIMEOUT_MS,
    };
    const readProps = async (): Promise<VisionSupport> =>
      readLlamaProps(await fetchJson(this.httpFetch, `${serverRoot}/props`, init, LlamaPropsPayloadSchema));
    const readCatalog = async (path: string): Promise<VisionSupport> =>
      readLmStudioModels(
        await fetchJson(this.httpFetch, `${serverRoot}${path}`, init, LmStudioModelsPayloadSchema),
        target.model,
      );
    const probes = [readProps, () => readCatalog('/api/v1/models'), () => readCatalog('/api/v0/models')];

    for (const probe of probes) {
      const support = await probe().catch((): VisionSupport => 'unknown');

      if (support !== 'unknown') {
        return support;
      }
    }

    return 'unknown';
  }
}
