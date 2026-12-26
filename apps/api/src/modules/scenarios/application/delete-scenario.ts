import { ScenarioNotFoundError } from './scenario-errors.js';
import type { ScenarioStore } from './scenario-store.js';

export interface DeleteScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'delete'>;
}

export async function deleteScenario(id: string, { scenarioStore }: DeleteScenarioDependencies): Promise<void> {
  const removed = await scenarioStore.delete(id);
  if (!removed) {
    throw new ScenarioNotFoundError(id);
  }
}
