import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import type { LibraryPromptChatStarter } from '../../prompt-library';
import { createChat } from '../api/create-chat';
import { chatListQueryKey } from '../queries/chat-list-query';

export function useLibraryPromptChatStarter(): LibraryPromptChatStarter {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: (promptId: string) => createChat({ systemPromptId: promptId }),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      await navigate({ params: { chatId: response.chat.id }, to: '/chat/$chatId' });
    },
  });

  return {
    error: mutation.error,
    failedPromptId: mutation.isError ? mutation.variables : null,
    pendingPromptId: mutation.isPending ? mutation.variables : null,
    start: (promptId) => mutation.mutate(promptId),
  };
}
