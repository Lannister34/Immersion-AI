import {
  type ChatWorldNotesResponse,
  ChatWorldNotesResponseSchema,
  type UpdateChatWorldNotesCommand,
  UpdateChatWorldNotesCommandSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateChatWorldNotes(
  chatId: string,
  command: UpdateChatWorldNotesCommand,
  options?: ApiRequestOptions,
): Promise<ChatWorldNotesResponse> {
  return apiClient.put(
    `/api/chats/${encodeURIComponent(chatId)}/world-notes`,
    command,
    UpdateChatWorldNotesCommandSchema,
    ChatWorldNotesResponseSchema,
    options,
  );
}
