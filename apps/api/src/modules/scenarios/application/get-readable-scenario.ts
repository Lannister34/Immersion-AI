import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';

import { type FindScenarioDependencies, findScenario } from './find-scenario.js';
import { ScenarioNotFoundError } from './scenario-errors.js';

export async function getReadableScenario(
  id: string,
  dependencies: FindScenarioDependencies,
): Promise<ScenarioDetailDto> {
  const scenario = await findScenario(id, dependencies);
  if (!scenario) {
    throw new ScenarioNotFoundError(id);
  }
  return scenario;
}
