import {
  type ChatWorldNotesResponse,
  ChatWorldNotesResponseSchema,
  UpdateChatWorldNotesEnabledCommandSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function setChatWorldNotesEnabled(
  chatId: string,
  enabled: boolean,
  options?: ApiRequestOptions,
): Promise<ChatWorldNotesResponse> {
  return apiClient.put(
    `/api/chats/${encodeURIComponent(chatId)}/world-notes/enabled`,
    { enabled },
    UpdateChatWorldNotesEnabledCommandSchema,
    ChatWorldNotesResponseSchema,
    options,
  );
}
