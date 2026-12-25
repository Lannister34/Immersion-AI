import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerateChatTitleResponse } from '@immersion/contracts/generation';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isApiProblem } from '../../../shared/api/api-error';
import { chatListQueryKey, chatSessionQueryKey } from '../../chats/data';
import { generateChatTitle } from '../api/generate-chat-title';

export function useGenerateChatTitle(chatId: string) {
  const queryClient = useQueryClient();
  const sessionKey = chatSessionQueryKey(chatId);

  return useMutation<GenerateChatTitleResponse, Error>({
    mutationFn: () => generateChatTitle(chatId),
    onSuccess: async (response) => {
      const cached = queryClient.getQueryData<ChatSessionDto>(sessionKey);
      if (cached) {
        queryClient.setQueryData<ChatSessionDto>(sessionKey, { ...cached, chat: response.chat });
      }
      await Promise.all([
        queryClient.invalidateQueries({ exact: true, queryKey: sessionKey }),
        queryClient.invalidateQueries({ queryKey: chatListQueryKey }),
      ]);
    },
    onError: async (error) => {
      if (isApiProblem(error, 'chat_title_conflict')) {
        await Promise.all([
          queryClient.invalidateQueries({ exact: true, queryKey: sessionKey }),
          queryClient.invalidateQueries({ queryKey: chatListQueryKey }),
        ]);
      }
    },
  });
}
