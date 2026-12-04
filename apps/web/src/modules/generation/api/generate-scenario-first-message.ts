import {
  type GenerateScenarioFirstMessageCommand,
  GenerateScenarioFirstMessageCommandSchema,
  type GenerateScenarioFirstMessageResponse,
  GenerateScenarioFirstMessageResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateScenarioFirstMessage(
  command: GenerateScenarioFirstMessageCommand,
  options?: ApiRequestOptions,
): Promise<GenerateScenarioFirstMessageResponse> {
  return apiClient.post(
    '/api/generation/scenario-first-message',
    command,
    GenerateScenarioFirstMessageCommandSchema,
    GenerateScenarioFirstMessageResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
