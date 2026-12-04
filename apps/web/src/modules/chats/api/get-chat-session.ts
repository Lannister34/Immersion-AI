import { type GetChatSessionResponse, GetChatSessionResponseSchema } from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getChatSession(chatId: string, options?: ApiRequestOptions): Promise<GetChatSessionResponse> {
  return apiClient.get(`/api/chats/${encodeURIComponent(chatId)}`, GetChatSessionResponseSchema, options);
}
