import type { UpdateChatTitleResponse } from '@immersion/contracts/chats';
import type { UseMutationResult } from '@tanstack/react-query';

import { updateChatTitle } from '../api/update-chat-title';
import { applyChatSummary } from '../queries/chat-session-cache';
import {
  type OptimisticChatSessionWrite,
  useOptimisticChatSessionMutation,
} from './use-optimistic-chat-session-mutation';

interface UpdateChatTitleVariables {
  title: string;
}

export function useUpdateChatTitle(
  chatId: string,
): UseMutationResult<UpdateChatTitleResponse, Error, UpdateChatTitleVariables, OptimisticChatSessionWrite> {
  return useOptimisticChatSessionMutation({
    applyOptimistic: (session, { title }: UpdateChatTitleVariables) => ({
      ...session,
      chat: { ...session.chat, title },
    }),
    applyResponse: (queryClient, response, sentFrom) => applyChatSummary(queryClient, response.chat, sentFrom),
    chatId,
    mutationFn: ({ title }) => updateChatTitle(chatId, { title }),
  });
}
