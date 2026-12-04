import {
  type GenerateCharacterDraftCommand,
  GenerateCharacterDraftCommandSchema,
  type GenerateCharacterDraftResponse,
  GenerateCharacterDraftResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateCharacterDraft(
  command: GenerateCharacterDraftCommand,
  options?: ApiRequestOptions,
): Promise<GenerateCharacterDraftResponse> {
  return apiClient.post(
    '/api/generation/character',
    command,
    GenerateCharacterDraftCommandSchema,
    GenerateCharacterDraftResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
