import type { UseMutationResult } from '@tanstack/react-query';

import { useDeleteEntity } from '../../../shared/hooks/use-delete-entity';
import { deleteChat } from '../api/delete-chat';
import { useChatDraftStore } from '../drafts/use-chat-draft-store';
import { chatListQueryKey } from '../queries/chat-list-query';
import { chatSessionQueryKey } from '../queries/chat-session-query';

export interface UseDeleteChatOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteChat(
  chatId: string,
  options: UseDeleteChatOptions = {},
): UseMutationResult<void, Error, void> {
  const chatDraftStore = useChatDraftStore();

  return useDeleteEntity({
    deleteEntity: () => deleteChat(chatId),
    detailQueryKey: chatSessionQueryKey(chatId),
    dropDraft: () => chatDraftStore.discard(chatId),
    listQueryKeys: [chatListQueryKey],
    onDeleted: options.onSuccess,
  });
}
