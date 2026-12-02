import type { ChatMessageMutationResponse, ChatSessionDto } from '@immersion/contracts/chats';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { chatReplyPromptPreviewQueryBaseKey } from '../../generation';
import { deleteChatMessage } from '../api/delete-chat-message';
import { chatListQueryKey } from '../queries/chat-list-query';
import { chatSessionQueryKey } from '../queries/chat-session-query';
import { removeOptimisticMessageAtIndex } from '../view-models/optimistic-chat-session';
import { chatMessageMutationKey } from './chat-message-mutation-key';

interface DeleteChatMessageVariables {
  messageIndex: number;
}

interface DeleteChatMessageContext {
  previousSession: ChatSessionDto | undefined;
}

export interface DeleteChatMessage {
  deleteMessage: (messageIndex: number) => Promise<void>;
  isPending: boolean;
}

export function useDeleteChatMessage(chatId: string): DeleteChatMessage {
  const queryClient = useQueryClient();
  const sessionKey = chatSessionQueryKey(chatId);
  const mutationKey = chatMessageMutationKey(chatId);

  const mutation = useMutation<
    ChatMessageMutationResponse,
    Error,
    DeleteChatMessageVariables,
    DeleteChatMessageContext
  >({
    mutationKey,
    mutationFn: ({ messageIndex }) => deleteChatMessage(chatId, messageIndex),
    onMutate: async ({ messageIndex }) => {
      await queryClient.cancelQueries({ queryKey: sessionKey });

      const previousSession = queryClient.getQueryData<ChatSessionDto>(sessionKey);
      if (previousSession) {
        queryClient.setQueryData<ChatSessionDto>(
          sessionKey,
          removeOptimisticMessageAtIndex(previousSession, messageIndex),
        );
      }

      return { previousSession };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousSession) {
        queryClient.setQueryData<ChatSessionDto>(sessionKey, context.previousSession);
      }
    },
    onSuccess: (response) => {
      queryClient.setQueryData(sessionKey, response.session);
      void queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      void queryClient.invalidateQueries({ queryKey: chatReplyPromptPreviewQueryBaseKey(chatId) });
    },
  });

  const deleteMessage = async (messageIndex: number): Promise<void> => {
    if (queryClient.isMutating({ mutationKey }) > 0) {
      return;
    }
    await mutation.mutateAsync({ messageIndex });
  };

  return { deleteMessage, isPending: mutation.isPending };
}
