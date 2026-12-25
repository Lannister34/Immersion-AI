import { beforeEach, onTestFinished, vi } from 'vitest';

import type { TestApi } from './test-api.js';

export interface ManualLlamaServerStarts {
  finish(api: TestApi): Promise<void>;
}

const HEALTH_POLL_INTERVAL_MS = 500;

export function useManualLlamaServerStarts(): ManualLlamaServerStarts {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  });

  return {
    async finish({ dependencies, llamaServer }) {
      const { port, status } = dependencies.runtimeProcess.getState();

      if (status !== 'starting') {
        throw new Error(`A llama-server can finish starting only while it starts, not while it is ${status}.`);
      }

      llamaServer.setHealthy(port, true);
      await vi.advanceTimersByTimeAsync(HEALTH_POLL_INTERVAL_MS);
    },
  };
}
