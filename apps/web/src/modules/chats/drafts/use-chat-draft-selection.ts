import { useCallback, useSyncExternalStore } from 'react';

import type { ChatDraftState } from './chat-draft';
import { useChatDraftStore } from './use-chat-draft-store';

export function useChatDraftSelection<Selected>(chatId: string, select: (draft: ChatDraftState) => Selected): Selected {
  const store = useChatDraftStore();
  const subscribe = useCallback((listener: () => void) => store.subscribe(chatId, listener), [chatId, store]);

  return useSyncExternalStore(subscribe, () => select(store.read(chatId)));
}
