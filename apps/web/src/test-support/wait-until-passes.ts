import { vi } from 'vitest';

import { SETTLE_TIMEOUT_MS } from './settle-timeout';

export async function waitUntilPasses(assertion: () => void): Promise<void> {
  await vi.waitFor(assertion, { timeout: SETTLE_TIMEOUT_MS });
}
