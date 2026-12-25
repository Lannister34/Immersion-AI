import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import type { PromptContextWindow } from '@immersion/contracts/generation';
import { useState } from 'react';

import { useApplyRuntimeContext } from '../../server-control';
import { type PendingRuntimeContext, toPendingRuntimeContext } from '../view-models/pending-runtime-context';

export type PendingContextPhase = 'waiting' | 'restarting' | 'model-down';

export interface PendingContextApply extends PendingRuntimeContext {
  apply: () => void;
  error: Error | null;
  phase: PendingContextPhase;
}

interface StartedApply {
  context: PendingRuntimeContext;
  contextSource: string;
}

function contextSourceOf(settings: ChatGenerationSettingsDto | undefined): string {
  return JSON.stringify([settings?.samplerPresetId ?? null, settings?.sampling.maxContextLength ?? null]);
}

export function usePendingContextApply(
  contextWindow: PromptContextWindow | undefined,
  settings: ChatGenerationSettingsDto | undefined,
): PendingContextApply | null {
  const mutation = useApplyRuntimeContext();
  const [started, setStarted] = useState<StartedApply | null>(null);
  const contextSource = contextSourceOf(settings);
  const pending = toPendingRuntimeContext(contextWindow);
  const isContextApplied = contextWindow?.source === 'runtime' && pending === null;

  if (started && mutation.isPending && started.contextSource !== contextSource) {
    setStarted({ ...started, contextSource });
  } else if (started && !mutation.isPending && (started.contextSource !== contextSource || isContextApplied)) {
    setStarted(null);
  }

  const start = (context: PendingRuntimeContext) => {
    setStarted({ context, contextSource });
    mutation.mutate(context.pendingContextSize);
  };

  if (started && mutation.isPending) {
    return { ...started.context, apply: () => start(started.context), error: null, phase: 'restarting' };
  }

  const error = started ? mutation.error : null;

  if (pending) {
    return { ...pending, apply: () => start(pending), error, phase: 'waiting' };
  }

  return started && error
    ? { ...started.context, apply: () => start(started.context), error, phase: 'model-down' }
    : null;
}
