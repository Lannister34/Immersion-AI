import {
  GenerateFirstMessageCommandSchema,
  type GenerateFirstMessageResponse,
  GenerateFirstMessageResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateFirstMessage(
  chatId: string,
  options?: ApiRequestOptions,
): Promise<GenerateFirstMessageResponse> {
  return apiClient.post(
    '/api/generation/first-message',
    { chatId },
    GenerateFirstMessageCommandSchema,
    GenerateFirstMessageResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
