import {
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
  type RuntimeStartCommand,
  RuntimeStartCommandSchema,
} from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function startRuntime(
  command: RuntimeStartCommand,
  options?: ApiRequestOptions,
): Promise<RuntimeOverviewResponse> {
  return apiClient.post(
    '/api/runtime/start',
    command,
    RuntimeStartCommandSchema,
    RuntimeOverviewResponseSchema,
    options,
  );
}
