import type { ChatMessageMutationResponse } from '@immersion/contracts/chats';
import { useQueryClient } from '@tanstack/react-query';

import { deleteChatMessage } from '../api/delete-chat-message';
import { applyChatSessionSnapshot } from '../queries/chat-session-cache';
import { removeOptimisticMessageAtIndex } from '../view-models/optimistic-chat-session';
import { chatMessageMutationKey } from './chat-message-mutation-key';
import { useOptimisticChatSessionMutation } from './use-optimistic-chat-session-mutation';

interface DeleteChatMessageVariables {
  messageIndex: number;
}

export interface DeleteChatMessage {
  deleteMessage: (messageIndex: number) => Promise<void>;
  isPending: boolean;
}

export function useDeleteChatMessage(chatId: string): DeleteChatMessage {
  const queryClient = useQueryClient();
  const mutationKey = chatMessageMutationKey(chatId);

  const mutation = useOptimisticChatSessionMutation({
    applyOptimistic: (session, { messageIndex }: DeleteChatMessageVariables) =>
      removeOptimisticMessageAtIndex(session, messageIndex),
    applyResponse: (client, response: ChatMessageMutationResponse, sentFrom) =>
      applyChatSessionSnapshot(client, response.session, sentFrom),
    chatId,
    mutationFn: ({ messageIndex }) => deleteChatMessage(chatId, messageIndex),
    mutationKey,
  });

  const deleteMessage = async (messageIndex: number): Promise<void> => {
    if (queryClient.isMutating({ mutationKey }) > 0) {
      return;
    }
    await mutation.mutateAsync({ messageIndex });
  };

  return { deleteMessage, isPending: mutation.isPending };
}
