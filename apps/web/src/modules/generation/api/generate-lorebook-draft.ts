import {
  GenerateLorebookDraftCommandSchema,
  type GenerateLorebookDraftResponse,
  GenerateLorebookDraftResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateLorebookDraft(
  concept: string,
  options?: ApiRequestOptions,
): Promise<GenerateLorebookDraftResponse> {
  return apiClient.post(
    '/api/generation/lorebook',
    { concept },
    GenerateLorebookDraftCommandSchema,
    GenerateLorebookDraftResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
