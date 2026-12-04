import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function deleteScenario(scenarioId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(`/api/scenarios/${encodeURIComponent(scenarioId)}`, options);
}
