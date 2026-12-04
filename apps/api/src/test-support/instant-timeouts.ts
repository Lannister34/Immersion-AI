import { vi } from 'vitest';

export function useInstantTimeouts(): readonly number[] {
  const delays: number[] = [];
  const realSetTimeout = globalThis.setTimeout;

  vi.stubGlobal('setTimeout', (callback: () => void, delayMs = 0) => {
    delays.push(delayMs);
    return realSetTimeout(callback, 0);
  });

  return delays;
}
