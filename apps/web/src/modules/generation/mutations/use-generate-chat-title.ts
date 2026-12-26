import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerateChatTitleResponse } from '@immersion/contracts/generation';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { isApiProblem } from '../../../shared/api/api-error';
import { applyChatSummary, readCachedChatSession, rereadChatSession } from '../../chats/data';
import { generateChatTitle } from '../api/generate-chat-title';

export function useGenerateChatTitle(
  chatId: string,
): UseMutationResult<GenerateChatTitleResponse, Error, void, ChatSessionDto | undefined> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => generateChatTitle(chatId),
    onMutate: () => readCachedChatSession(queryClient, chatId),
    onError: (error) => {
      if (isApiProblem(error, 'chat_title_conflict')) {
        void rereadChatSession(queryClient, chatId);
      }
    },
    onSuccess: ({ chat }, _variables, sentFrom) => applyChatSummary(queryClient, chat, sentFrom),
  });
}
