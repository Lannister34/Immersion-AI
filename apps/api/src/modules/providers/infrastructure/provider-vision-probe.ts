import type { VisionSupport } from '@immersion/contracts/generation';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { fetchJson } from '../../../platform/outbound-http/fetch-json.js';
import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import type { VisionProbe, VisionProbeTarget } from '../application/vision-probe.js';
import { resolveCatalogVisionSupport, visionSourceByApiKind } from '../domain/cloud-vision-models.js';
import { providerAuthHeaders } from '../domain/provider-auth-headers.js';
import { normalizeProviderBaseUrl, resolveProviderServerRoot } from '../domain/provider-url.js';
import { type LlamaPropsPayload, LlamaPropsPayloadSchema } from './llama-props-payload-schema.js';
import {
  type LmStudioModel,
  type LmStudioModelsPayload,
  LmStudioModelsPayloadSchema,
} from './lm-studio-models-payload-schema.js';
import { visionProbeCacheKey } from './vision-probe-cache-key.js';
import {
  createVisionProbeFailureLog,
  type VisionProbeFailure,
  type VisionProbeFailureLog,
} from './vision-probe-failure-log.js';

const PROBE_TIMEOUT_MS = 1500;
const KNOWN_TTL_MS = 60_000;
const UNKNOWN_TTL_MS = 30_000;

export interface VisionProbeDependencies {
  readonly httpFetch: HttpFetch;
  readonly clock: Clock;
  readonly logger: Pick<LogPort, 'warn'>;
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
  private readonly failureLog: VisionProbeFailureLog;

  constructor(dependencies: VisionProbeDependencies) {
    this.httpFetch = dependencies.httpFetch;
    this.clock = dependencies.clock;
    this.failureLog = createVisionProbeFailureLog(dependencies.logger);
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
    const source = visionSourceByApiKind[target.apiKind];

    if (source.kind === 'catalog') {
      return resolveCatalogVisionSupport(source, target.model);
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
    const readProps = async (path: string): Promise<VisionSupport> =>
      readLlamaProps(await fetchJson(this.httpFetch, `${serverRoot}${path}`, init, LlamaPropsPayloadSchema));
    const readCatalog = async (path: string): Promise<VisionSupport> =>
      readLmStudioModels(
        await fetchJson(this.httpFetch, `${serverRoot}${path}`, init, LmStudioModelsPayloadSchema),
        target.model,
      );
    const probes = [
      { path: '/props', read: readProps },
      { path: '/api/v1/models', read: readCatalog },
      { path: '/api/v0/models', read: readCatalog },
    ];
    const failures: VisionProbeFailure[] = [];

    for (const { path, read } of probes) {
      try {
        const support = await read(path);

        if (support !== 'unknown') {
          this.failureLog.answered();

          return support;
        }
      } catch (error) {
        failures.push({ error, path });
      }
    }

    if (failures.length === 0) {
      this.failureLog.answered();
    } else {
      this.failureLog.failed(target, failures);
    }

    return 'unknown';
  }
}
