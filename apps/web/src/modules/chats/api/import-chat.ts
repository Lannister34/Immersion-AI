import {
  type ImportChatCommand,
  ImportChatCommandSchema,
  type ImportChatResponse,
  ImportChatResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function importChat(command: ImportChatCommand, options?: ApiRequestOptions): Promise<ImportChatResponse> {
  return apiClient.post('/api/chats/import', command, ImportChatCommandSchema, ImportChatResponseSchema, options);
}
