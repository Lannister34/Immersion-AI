import {
  type GenerateCharacterFieldCommand,
  GenerateCharacterFieldCommandSchema,
  type GenerateCharacterFieldResponse,
  GenerateCharacterFieldResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateCharacterField(
  command: GenerateCharacterFieldCommand,
  options?: ApiRequestOptions,
): Promise<GenerateCharacterFieldResponse> {
  return apiClient.post(
    '/api/generation/character-field',
    command,
    GenerateCharacterFieldCommandSchema,
    GenerateCharacterFieldResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
