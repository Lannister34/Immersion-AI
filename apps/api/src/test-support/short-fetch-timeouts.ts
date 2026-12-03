import { Agent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { onTestFinished } from 'vitest';

export function useShortFetchTimeouts(timeoutMs: number): void {
  const previousDispatcher = getGlobalDispatcher();
  const agent = new Agent({ bodyTimeout: timeoutMs, headersTimeout: timeoutMs });
  setGlobalDispatcher(agent);
  onTestFinished(async () => {
    setGlobalDispatcher(previousDispatcher);
    await agent.close();
  });
}
