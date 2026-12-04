import {
  type SaveScenarioCommand,
  SaveScenarioCommandSchema,
  type ScenarioDetailResponse,
  ScenarioDetailResponseSchema,
} from '@immersion/contracts/scenarios';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateScenario(
  scenarioId: string,
  command: SaveScenarioCommand,
  options?: ApiRequestOptions,
): Promise<ScenarioDetailResponse> {
  return apiClient.put(
    `/api/scenarios/${encodeURIComponent(scenarioId)}`,
    command,
    SaveScenarioCommandSchema,
    ScenarioDetailResponseSchema,
    options,
  );
}

export function createScenario(
  command: SaveScenarioCommand,
  options?: ApiRequestOptions,
): Promise<ScenarioDetailResponse> {
  return apiClient.post('/api/scenarios', command, SaveScenarioCommandSchema, ScenarioDetailResponseSchema, options);
}
