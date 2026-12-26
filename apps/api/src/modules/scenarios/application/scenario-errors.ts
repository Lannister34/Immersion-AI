import type { JsonFileImportRefusal } from '../../../platform/storage/json-file-import-refusal.js';

export class ScenarioNotFoundError extends Error {
  constructor(scenarioId: string) {
    super(`Scenario not found: ${scenarioId}`);
    this.name = 'ScenarioNotFoundError';
  }
}

export class ScenarioUnreadableError extends Error {
  constructor(scenarioId: string) {
    super(`Scenario ${scenarioId} is stored in a form that cannot be read, so it is not overwritten.`);
    this.name = 'ScenarioUnreadableError';
  }
}

export class InvalidScenarioFileError extends Error {
  constructor(readonly refusal: JsonFileImportRefusal) {
    super(`The imported file is not a scenario: ${refusal}.`);
    this.name = 'InvalidScenarioFileError';
  }
}
