import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type MutationKey,
  type QueryClient,
  type UseMutationResult,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { invalidateChatTranscript, readCachedChatSession, rereadChatSession } from '../queries/chat-session-cache';
import { chatSessionQueryKey } from '../queries/chat-session-query';
import { revertOptimisticChange } from '../view-models/optimistic-chat-session';

export interface OptimisticChatSessionMutationOptions<TVariables, TResponse> {
  applyOptimistic: (session: ChatSessionDto, variables: TVariables) => ChatSessionDto;
  applyResponse: (
    queryClient: QueryClient,
    response: TResponse,
    sentFrom: ChatSessionDto | undefined,
    variables: TVariables,
  ) => void;
  chatId: string;
  mutationFn: (variables: TVariables) => Promise<TResponse>;
  mutationKey?: MutationKey;
  refreshAfterFailure?: (queryClient: QueryClient) => void;
}

export interface OptimisticChatSessionWrite {
  interruptedRead: boolean;
  previousSession: ChatSessionDto | undefined;
  sentFrom: ChatSessionDto | undefined;
}

export function useOptimisticChatSessionMutation<TVariables, TResponse>({
  applyOptimistic,
  applyResponse,
  chatId,
  mutationFn,
  mutationKey,
  refreshAfterFailure,
}: OptimisticChatSessionMutationOptions<TVariables, TResponse>): UseMutationResult<
  TResponse,
  Error,
  TVariables,
  OptimisticChatSessionWrite
> {
  const queryClient = useQueryClient();
  const queryKey = chatSessionQueryKey(chatId);

  return useMutation({
    ...(mutationKey ? { mutationKey } : {}),
    mutationFn,
    onMutate: async (variables): Promise<OptimisticChatSessionWrite> => {
      const state = queryClient.getQueryState(queryKey);
      const interruptedRead = state !== undefined && (state.fetchStatus !== 'idle' || state.isInvalidated);
      await queryClient.cancelQueries({ exact: true, queryKey });

      const previousSession = readCachedChatSession(queryClient, chatId);
      if (previousSession) {
        queryClient.setQueryData<ChatSessionDto>(queryKey, applyOptimistic(previousSession, variables));
      }
      return { interruptedRead, previousSession, sentFrom: readCachedChatSession(queryClient, chatId) };
    },
    onError: (_error, _variables, write) => {
      const current = readCachedChatSession(queryClient, chatId);
      if (current && write?.previousSession && write.sentFrom) {
        const change = { after: write.sentFrom, before: write.previousSession };
        queryClient.setQueryData<ChatSessionDto>(queryKey, revertOptimisticChange(current, change));
      }
      void rereadChatSession(queryClient, chatId);
      refreshAfterFailure?.(queryClient);
    },
    onSuccess: (response, variables, { interruptedRead, sentFrom }) => {
      applyResponse(queryClient, response, sentFrom, variables);
      if (interruptedRead) {
        void invalidateChatTranscript(queryClient, chatId);
      }
    },
  });
}
