import { type RuntimeOverviewResponse, RuntimeOverviewResponseSchema } from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getRuntimeOverview(options?: ApiRequestOptions): Promise<RuntimeOverviewResponse> {
  return apiClient.get('/api/runtime/overview', RuntimeOverviewResponseSchema, options);
}
