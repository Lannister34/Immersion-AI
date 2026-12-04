import {
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
  RuntimeStopCommandSchema,
} from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function stopRuntime(options?: ApiRequestOptions): Promise<RuntimeOverviewResponse> {
  return apiClient.post('/api/runtime/stop', {}, RuntimeStopCommandSchema, RuntimeOverviewResponseSchema, options);
}
