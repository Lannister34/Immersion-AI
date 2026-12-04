import {
  type RuntimeConfigCommand,
  RuntimeConfigCommandSchema,
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function saveRuntimeConfig(
  command: RuntimeConfigCommand,
  options?: ApiRequestOptions,
): Promise<RuntimeOverviewResponse> {
  return apiClient.put(
    '/api/runtime/config',
    command,
    RuntimeConfigCommandSchema,
    RuntimeOverviewResponseSchema,
    options,
  );
}
