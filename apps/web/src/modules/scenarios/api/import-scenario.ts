import {
  type ImportScenarioCommand,
  ImportScenarioCommandSchema,
  type ScenarioDetailResponse,
  ScenarioDetailResponseSchema,
} from '@immersion/contracts/scenarios';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function importScenario(
  command: ImportScenarioCommand,
  options?: ApiRequestOptions,
): Promise<ScenarioDetailResponse> {
  return apiClient.post(
    '/api/scenarios/import',
    command,
    ImportScenarioCommandSchema,
    ScenarioDetailResponseSchema,
    options,
  );
}
