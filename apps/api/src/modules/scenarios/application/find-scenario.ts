import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';

import { toScenarioDetailDto } from './scenario-dto.js';
import { ScenarioUnreadableError } from './scenario-errors.js';
import type { ScenarioStore } from './scenario-store.js';

export interface FindScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'read'>;
}

export async function findScenario(
  id: string,
  { scenarioStore }: FindScenarioDependencies,
): Promise<ScenarioDetailDto | null> {
  try {
    const record = await scenarioStore.read(id);
    return record ? toScenarioDetailDto(record) : null;
  } catch (error) {
    if (error instanceof ScenarioUnreadableError) return null;
    throw error;
  }
}
