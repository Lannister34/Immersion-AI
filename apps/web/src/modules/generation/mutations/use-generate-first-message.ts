import type { GenerateFirstMessageResponse } from '@immersion/contracts/generation';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { chatListQueryKey, chatSessionQueryKey } from '../../chats/data';
import { generateFirstMessage } from '../api/generate-first-message';

export function useGenerateFirstMessage(chatId: string) {
  const queryClient = useQueryClient();
  const sessionKey = chatSessionQueryKey(chatId);

  return useMutation<GenerateFirstMessageResponse, Error>({
    mutationFn: () => generateFirstMessage(chatId),
    onSuccess: async (response) => {
      queryClient.setQueryData<GenerateFirstMessageResponse['session']>(sessionKey, (current) =>
        current === undefined || current.messages.length === 0 ? response.session : current,
      );
      await Promise.all([
        queryClient.invalidateQueries({ exact: true, queryKey: sessionKey }),
        queryClient.invalidateQueries({ queryKey: chatListQueryKey }),
      ]);
    },
  });
}
