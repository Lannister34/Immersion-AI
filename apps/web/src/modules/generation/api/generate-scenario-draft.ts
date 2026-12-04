import {
  type GenerateScenarioDraftCommand,
  GenerateScenarioDraftCommandSchema,
  type GenerateScenarioDraftResponse,
  GenerateScenarioDraftResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateScenarioDraft(
  command: GenerateScenarioDraftCommand,
  options?: ApiRequestOptions,
): Promise<GenerateScenarioDraftResponse> {
  return apiClient.post(
    '/api/generation/scenario',
    command,
    GenerateScenarioDraftCommandSchema,
    GenerateScenarioDraftResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
