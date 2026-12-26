import type { LogPort } from '../../../platform/logging/log-port.js';
import { fetchFailureCodeOf } from '../../../platform/outbound-http/fetch-failure-code.js';
import type { VisionProbeTarget } from '../application/vision-probe.js';
import { visionProbeCacheKey } from './vision-probe-cache-key.js';

export interface VisionProbeFailure {
  readonly error: unknown;
  readonly path: string;
}

export interface VisionProbeFailureLog {
  answered(): void;
  failed(target: VisionProbeTarget, failures: readonly VisionProbeFailure[]): void;
}

function reasonOf(error: unknown): string {
  return fetchFailureCodeOf(error) ?? (error instanceof Error ? error.name : typeof error);
}

export function createVisionProbeFailureLog(logger: Pick<LogPort, 'warn'>): VisionProbeFailureLog {
  let reported: string | null = null;

  return {
    answered() {
      reported = null;
    },

    failed(target, failures) {
      const reasons = failures.map(({ error, path }) => ({ path, reason: reasonOf(error) }));
      const state = JSON.stringify([visionProbeCacheKey(target), reasons]);

      if (state === reported) return;

      reported = state;
      logger.warn(
        { failures: reasons, origin: URL.parse(target.baseUrl.trim())?.origin ?? null },
        'Vision support is unknown: asking the provider failed',
      );
    },
  };
}
