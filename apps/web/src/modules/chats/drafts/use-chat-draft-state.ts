import { useCallback, useSyncExternalStore } from 'react';

import type { ChatDraftState } from './chat-draft';
import { useChatDraftStore } from './use-chat-draft-store';

export function useChatDraftState(chatId: string): ChatDraftState {
  const store = useChatDraftStore();
  const subscribe = useCallback((listener: () => void) => store.subscribe(chatId, listener), [chatId, store]);
  const read = useCallback(() => store.read(chatId), [chatId, store]);

  return useSyncExternalStore(subscribe, read);
}
