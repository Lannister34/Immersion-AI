import type { PromptContextWindow } from '@immersion/contracts/generation';

export interface PendingRuntimeContext {
  pendingContextSize: number;
  runningContextSize: number;
}

export function toPendingRuntimeContext(contextWindow: PromptContextWindow | undefined): PendingRuntimeContext | null {
  if (!contextWindow || contextWindow.source !== 'runtime' || contextWindow.pendingSize === null) {
    return null;
  }

  return { pendingContextSize: contextWindow.pendingSize, runningContextSize: contextWindow.size };
}
