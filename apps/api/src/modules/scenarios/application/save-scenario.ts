import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';
import { assertWritablePromptTemplate } from '@immersion/domain/prompting';

import { toScenarioDetailDto } from './scenario-dto.js';
import { ScenarioNotFoundError } from './scenario-errors.js';
import type { ScenarioFields, ScenarioStore } from './scenario-store.js';

export interface UpdateScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'update'>;
}

export interface CreateScenarioDependencies {
  readonly scenarioStore: Pick<ScenarioStore, 'create'>;
}

export async function updateScenario(
  id: string,
  fields: ScenarioFields,
  { scenarioStore }: UpdateScenarioDependencies,
): Promise<ScenarioDetailDto> {
  const record = await scenarioStore.update(id, (stored) => {
    assertWritablePromptTemplate({
      field: 'scenario-first-message',
      stored: stored.firstMessage,
      template: fields.firstMessage,
    });
    return fields;
  });
  if (!record) {
    throw new ScenarioNotFoundError(id);
  }
  return toScenarioDetailDto({ ...record, ...fields });
}

export async function createScenario(
  fields: ScenarioFields,
  { scenarioStore }: CreateScenarioDependencies,
): Promise<ScenarioDetailDto> {
  assertWritablePromptTemplate({ field: 'scenario-first-message', stored: null, template: fields.firstMessage });
  const record = await scenarioStore.create(fields);
  return toScenarioDetailDto({ ...record, ...fields });
}
