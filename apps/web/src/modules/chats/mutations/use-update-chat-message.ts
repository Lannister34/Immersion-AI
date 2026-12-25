import type { ChatMessageMutationResponse, UpdateChatMessageCommand } from '@immersion/contracts/chats';
import type { UseMutationResult } from '@tanstack/react-query';

import { updateChatMessage } from '../api/update-chat-message';
import { applyChatSessionSnapshot } from '../queries/chat-session-cache';
import { replaceOptimisticMessageContent } from '../view-models/optimistic-chat-session';
import { chatMessageMutationKey } from './chat-message-mutation-key';
import {
  type OptimisticChatSessionWrite,
  useOptimisticChatSessionMutation,
} from './use-optimistic-chat-session-mutation';

interface UpdateChatMessageVariables {
  command: UpdateChatMessageCommand;
  messageIndex: number;
}

export function useUpdateChatMessage(
  chatId: string,
): UseMutationResult<ChatMessageMutationResponse, Error, UpdateChatMessageVariables, OptimisticChatSessionWrite> {
  return useOptimisticChatSessionMutation({
    applyOptimistic: (session, { command, messageIndex }: UpdateChatMessageVariables) =>
      replaceOptimisticMessageContent(session, messageIndex, command.content),
    applyResponse: (queryClient, response, sentFrom) =>
      applyChatSessionSnapshot(queryClient, response.session, sentFrom),
    chatId,
    mutationFn: ({ command, messageIndex }) => updateChatMessage(chatId, messageIndex, command),
    mutationKey: chatMessageMutationKey(chatId),
  });
}
