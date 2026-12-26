import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';

import { toScenarioDetailDto } from './scenario-dto.js';
import { ScenarioNotFoundError } from './scenario-errors.js';
import type { ScenarioStore } from './scenario-store.js';

export interface GetScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'read'>;
}

export async function getScenario(id: string, { scenarioStore }: GetScenarioDependencies): Promise<ScenarioDetailDto> {
  const record = await scenarioStore.read(id);
  if (!record) {
    throw new ScenarioNotFoundError(id);
  }
  return toScenarioDetailDto(record);
}
