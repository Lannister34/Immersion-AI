import {
  type ApplyRuntimeContextCommand,
  ApplyRuntimeContextCommandSchema,
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { RUNTIME_CONTEXT_APPLY_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function applyRuntimeContext(
  command: ApplyRuntimeContextCommand,
  options?: ApiRequestOptions,
): Promise<RuntimeOverviewResponse> {
  return apiClient.post(
    '/api/runtime/apply-context',
    command,
    ApplyRuntimeContextCommandSchema,
    RuntimeOverviewResponseSchema,
    { timeoutMs: RUNTIME_CONTEXT_APPLY_REQUEST_TIMEOUT_MS, ...options },
  );
}
