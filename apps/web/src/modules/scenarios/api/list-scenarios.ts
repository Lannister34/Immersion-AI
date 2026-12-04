import { type ScenarioListResponse, ScenarioListResponseSchema } from '@immersion/contracts/scenarios';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function listScenarios(options?: ApiRequestOptions): Promise<ScenarioListResponse> {
  return apiClient.get('/api/scenarios', ScenarioListResponseSchema, options);
}
