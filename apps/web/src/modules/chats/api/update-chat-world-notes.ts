import {
  type ChatWorldNotesResponse,
  ChatWorldNotesResponseSchema,
  type UpdateChatWorldNotesCommand,
  UpdateChatWorldNotesCommandSchema,
} from '@immersion/contracts/chats';

import { apiPut } from '../../../shared/api/client';

export function updateChatWorldNotes(
  chatId: string,
  command: UpdateChatWorldNotesCommand,
): Promise<ChatWorldNotesResponse> {
  return apiPut(
    `/api/chats/${encodeURIComponent(chatId)}/world-notes`,
    command,
    UpdateChatWorldNotesCommandSchema,
    ChatWorldNotesResponseSchema,
  );
}
