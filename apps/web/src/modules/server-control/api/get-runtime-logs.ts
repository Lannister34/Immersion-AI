import { type RuntimeLogsResponse, RuntimeLogsResponseSchema } from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getRuntimeLogs(options?: ApiRequestOptions): Promise<RuntimeLogsResponse> {
  return apiClient.get('/api/runtime/logs', RuntimeLogsResponseSchema, options);
}
