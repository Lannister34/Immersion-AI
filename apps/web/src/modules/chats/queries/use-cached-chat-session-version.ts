import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

import { readCachedChatSessionVersion } from './chat-session-cache';

export function useCachedChatSessionVersion(chatId: string): number {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (listener: () => void) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(listener)),
    [queryClient],
  );

  return useSyncExternalStore(subscribe, () => readCachedChatSessionVersion(queryClient, chatId));
}
