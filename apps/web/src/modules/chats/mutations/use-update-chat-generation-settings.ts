import type {
  ChatSessionDto,
  UpdateChatGenerationSettingsCommand,
  UpdateChatGenerationSettingsResponse,
} from '@immersion/contracts/chats';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { updateChatGenerationSettings } from '../api/update-chat-generation-settings';
import { applyChatSessionSnapshot, readCachedChatSession } from '../queries/chat-session-cache';

export function useUpdateChatGenerationSettings(
  chatId: string,
): UseMutationResult<
  UpdateChatGenerationSettingsResponse,
  Error,
  UpdateChatGenerationSettingsCommand,
  ChatSessionDto | undefined
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (command: UpdateChatGenerationSettingsCommand) => updateChatGenerationSettings(chatId, command),
    onMutate: () => readCachedChatSession(queryClient, chatId),
    onSuccess: (session, _command, sentFrom) => applyChatSessionSnapshot(queryClient, session, sentFrom),
  });
}
