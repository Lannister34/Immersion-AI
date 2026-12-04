import {
  type ChatMessageMutationResponse,
  ChatMessageMutationResponseSchema,
  type UpdateChatMessageCommand,
  UpdateChatMessageCommandSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateChatMessage(
  chatId: string,
  messageIndex: number,
  command: UpdateChatMessageCommand,
  options?: ApiRequestOptions,
): Promise<ChatMessageMutationResponse> {
  return apiClient.patch(
    `/api/chats/${encodeURIComponent(chatId)}/messages/${messageIndex}`,
    command,
    UpdateChatMessageCommandSchema,
    ChatMessageMutationResponseSchema,
    options,
  );
}
