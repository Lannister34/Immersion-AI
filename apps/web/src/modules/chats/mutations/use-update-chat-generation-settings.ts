import type {
  ChatSessionDto,
  UpdateChatGenerationSettingsCommand,
  UpdateChatGenerationSettingsResponse,
} from '@immersion/contracts/chats';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { updateChatGenerationSettings } from '../api/update-chat-generation-settings';
import { clearRefusedChatSettings, keepRefusedChatSettings } from '../drafts/chat-draft';
import { useChatDraftStore } from '../drafts/use-chat-draft-store';
import { applyChatSessionSnapshot, readCachedChatSession } from '../queries/chat-session-cache';
import type { GenerationSettingsEdit } from '../view-models/generation-settings-edit';

export interface ChatGenerationSettingsSave {
  readonly command: UpdateChatGenerationSettingsCommand;
  readonly edit: GenerationSettingsEdit;
}

export function useUpdateChatGenerationSettings(
  chatId: string,
): UseMutationResult<
  UpdateChatGenerationSettingsResponse,
  Error,
  ChatGenerationSettingsSave,
  ChatSessionDto | undefined
> {
  const queryClient = useQueryClient();
  const draftStore = useChatDraftStore();

  return useMutation({
    mutationFn: ({ command }: ChatGenerationSettingsSave) => updateChatGenerationSettings(chatId, command),
    onMutate: () => readCachedChatSession(queryClient, chatId),
    onError: (error, { edit }) => {
      const message = getApiErrorMessage(error, 'Не удалось сохранить настройки чата.');
      draftStore.update(chatId, (draft) => keepRefusedChatSettings(draft, { ...edit, message }));
    },
    onSuccess: (session, _save, sentFrom) => {
      applyChatSessionSnapshot(queryClient, session, sentFrom);
      draftStore.update(chatId, clearRefusedChatSettings);
    },
  });
}
