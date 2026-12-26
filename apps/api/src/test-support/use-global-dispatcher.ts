import { type Dispatcher, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { onTestFinished } from 'vitest';

export function useGlobalDispatcher(dispatcher: Dispatcher): void {
  const previousDispatcher = getGlobalDispatcher();
  setGlobalDispatcher(dispatcher);
  onTestFinished(async () => {
    setGlobalDispatcher(previousDispatcher);
    await dispatcher.close();
  });
}
