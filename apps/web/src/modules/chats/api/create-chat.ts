import {
  type CreateChatCommand,
  CreateChatCommandSchema,
  type CreateChatResponse,
  CreateChatResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function createChat(command: CreateChatCommand, options?: ApiRequestOptions): Promise<CreateChatResponse> {
  return apiClient.post('/api/chats', command, CreateChatCommandSchema, CreateChatResponseSchema, options);
}
