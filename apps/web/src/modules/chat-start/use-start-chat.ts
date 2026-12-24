import type { CreateChatCommand } from '@immersion/contracts/chats';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { getApiErrorMessage } from '../../shared/api/get-api-error-message';
import { createChat } from '../chats/api/create-chat';
import { chatListQueryKey } from '../chats/queries/chat-list-query';

export interface StartChat {
  command: CreateChatCommand | null;
  error: Error | null;
  errorMessage: string | null;
  isPending: boolean;
  start: (command: CreateChatCommand) => void;
}

export function useStartChat(): StartChat {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { error, isPending, mutate, variables } = useMutation({
    mutationFn: (command: CreateChatCommand) => createChat(command),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      await navigate({ to: '/chat/$chatId', params: { chatId: response.chat.id } });
    },
  });

  return {
    command: variables ?? null,
    error,
    errorMessage: error === null ? null : getApiErrorMessage(error, 'Не удалось создать чат.'),
    isPending,
    start: (command) => mutate(command),
  };
}
