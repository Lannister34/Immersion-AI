import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function deleteChat(chatId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(`/api/chats/${encodeURIComponent(chatId)}`, options);
}
