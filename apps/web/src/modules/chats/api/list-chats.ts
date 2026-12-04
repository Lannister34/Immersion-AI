import { type ChatListResponse, ChatListResponseSchema } from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export interface ListChatsParams {
  searchText?: string;
}

export function listChats(params: ListChatsParams = {}, options?: ApiRequestOptions): Promise<ChatListResponse> {
  const search = params.searchText?.trim();
  const path = search ? `/api/chats?q=${encodeURIComponent(search)}` : '/api/chats';
  return apiClient.get(path, ChatListResponseSchema, options);
}
