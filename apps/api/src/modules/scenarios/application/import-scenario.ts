import type { ImportScenarioCommand, ScenarioDetailDto } from '@immersion/contracts/scenarios';

import { toScenarioDetailDto } from './scenario-dto.js';
import type { ScenarioStore } from './scenario-store.js';

export interface ImportScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'importFile'>;
}

export async function importScenario(
  { contentBase64, fileName }: ImportScenarioCommand,
  { scenarioStore }: ImportScenarioDependencies,
): Promise<ScenarioDetailDto> {
  return toScenarioDetailDto(await scenarioStore.importFile({ bytes: Buffer.from(contentBase64, 'base64'), fileName }));
}
