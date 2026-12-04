import { type ChatMessageMutationResponse, ChatMessageMutationResponseSchema } from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function deleteChatMessage(
  chatId: string,
  messageIndex: number,
  options?: ApiRequestOptions,
): Promise<ChatMessageMutationResponse> {
  return apiClient.delete(
    `/api/chats/${encodeURIComponent(chatId)}/messages/${messageIndex}`,
    ChatMessageMutationResponseSchema,
    options,
  );
}
