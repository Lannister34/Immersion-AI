import { describe, expect, it } from 'vitest';

import { getReadableScenario } from './get-readable-scenario.js';
import { ScenarioNotFoundError, ScenarioUnreadableError } from './scenario-errors.js';

describe('getReadableScenario', () => {
  it('counts a damaged scenario as a missing one, so no chat is started from it', async () => {
    const missing = { read: () => Promise.resolve(null) };
    const damaged = { read: (id: string) => Promise.reject(new ScenarioUnreadableError(id)) };

    await expect(getReadableScenario('Порт.json', { scenarioStore: missing })).rejects.toBeInstanceOf(
      ScenarioNotFoundError,
    );
    await expect(getReadableScenario('Порт.json', { scenarioStore: damaged })).rejects.toBeInstanceOf(
      ScenarioNotFoundError,
    );
  });
});
