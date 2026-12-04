import { type ScenarioDetailResponse, ScenarioDetailResponseSchema } from '@immersion/contracts/scenarios';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getScenario(scenarioId: string, options?: ApiRequestOptions): Promise<ScenarioDetailResponse> {
  return apiClient.get(`/api/scenarios/${encodeURIComponent(scenarioId)}`, ScenarioDetailResponseSchema, options);
}
