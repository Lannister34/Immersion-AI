import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerateFirstMessageResponse } from '@immersion/contracts/generation';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { applyChatSessionSnapshot, readCachedChatSession } from '../../chats/data';
import { generateFirstMessage } from '../api/generate-first-message';

export function useGenerateFirstMessage(
  chatId: string,
): UseMutationResult<GenerateFirstMessageResponse, Error, void, ChatSessionDto | undefined> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => generateFirstMessage(chatId),
    onMutate: () => readCachedChatSession(queryClient, chatId),
    onSuccess: ({ session }, _variables, sentFrom) => applyChatSessionSnapshot(queryClient, session, sentFrom),
  });
}
