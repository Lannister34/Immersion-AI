import {
  type ChatWorldNotesResponse,
  ChatWorldNotesResponseSchema,
  UpdateChatWorldNotesEnabledCommandSchema,
} from '@immersion/contracts/chats';

import { apiPut } from '../../../shared/api/client';

export function setChatWorldNotesEnabled(chatId: string, enabled: boolean): Promise<ChatWorldNotesResponse> {
  return apiPut(
    `/api/chats/${encodeURIComponent(chatId)}/world-notes/enabled`,
    { enabled },
    UpdateChatWorldNotesEnabledCommandSchema,
    ChatWorldNotesResponseSchema,
  );
}
