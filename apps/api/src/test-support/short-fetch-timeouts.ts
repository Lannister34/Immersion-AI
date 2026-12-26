import { Agent } from 'undici';

import { useGlobalDispatcher } from './use-global-dispatcher.js';

export function useShortFetchTimeouts(timeoutMs: number): void {
  useGlobalDispatcher(new Agent({ bodyTimeout: timeoutMs, headersTimeout: timeoutMs }));
}
