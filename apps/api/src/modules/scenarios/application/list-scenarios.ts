import { type ScenarioListResponse, ScenarioListResponseSchema } from '@immersion/contracts/scenarios';

import { toScenarioSummaryDto } from './scenario-dto.js';
import type { ScenarioStore } from './scenario-store.js';

export interface ListScenariosDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'list'>;
}

export async function listScenarios({ scenarioStore }: ListScenariosDependencies): Promise<ScenarioListResponse> {
  const records = await scenarioStore.list();
  return ScenarioListResponseSchema.parse({ items: records.map(toScenarioSummaryDto) });
}
