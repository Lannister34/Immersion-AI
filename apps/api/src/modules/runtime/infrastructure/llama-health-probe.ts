import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import { llamaServerUrl } from '../domain/llama-server-address.js';
import { LlamaHealthResponseSchema } from './llama-health-response-schema.js';

export interface LlamaHealthProbe {
  isHealthy(port: number, timeoutMs: number): Promise<boolean>;
}

export interface LlamaHealthProbeOptions {
  readonly httpFetch: HttpFetch;
}

export function createLlamaHealthProbe({ httpFetch }: LlamaHealthProbeOptions): LlamaHealthProbe {
  return {
    async isHealthy(port, timeoutMs) {
      try {
        const response = await httpFetch(`${llamaServerUrl(port)}/health`, {
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          return false;
        }

        const payload = LlamaHealthResponseSchema.safeParse(await response.json());
        return payload.success && payload.data.status === 'ok';
      } catch {
        return false;
      }
    },
  };
}
