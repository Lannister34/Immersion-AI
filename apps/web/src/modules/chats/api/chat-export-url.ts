import { apiClient } from '../../../shared/api/app-api-client';

export function chatExportUrl(chatId: string): string {
  return apiClient.url(`/api/chats/${encodeURIComponent(chatId)}/export`);
}
