import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

const HANG_DETECTION_TIMEOUT_MS = 120_000;
const SETTLE_TIMEOUT_MS = 30_000;

export default defineConfig({
  resolve: {
    alias: {
      '@immersion/contracts': fileURLToPath(new URL('../../packages/contracts/src', import.meta.url)),
      '@immersion/domain': fileURLToPath(new URL('../../packages/domain/src', import.meta.url)),
    },
  },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    environment: 'node',
    expect: { poll: { timeout: SETTLE_TIMEOUT_MS } },
    hookTimeout: HANG_DETECTION_TIMEOUT_MS,
    include: ['src/**/*.test.ts'],
    maxWorkers: '50%',
    restoreMocks: true,
    setupFiles: ['src/test-support/vitest-setup.ts'],
    testTimeout: HANG_DETECTION_TIMEOUT_MS,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
