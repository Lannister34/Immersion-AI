import {
  GenerateChatTitleCommandSchema,
  type GenerateChatTitleResponse,
  GenerateChatTitleResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateChatTitle(chatId: string, options?: ApiRequestOptions): Promise<GenerateChatTitleResponse> {
  return apiClient.post(
    '/api/generation/chat-title',
    { chatId },
    GenerateChatTitleCommandSchema,
    GenerateChatTitleResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
