import { describe, expect, it, vi } from 'vitest';

import { findScenario } from './find-scenario.js';
import { ScenarioUnreadableError } from './scenario-errors.js';
import type { ScenarioRecord, ScenarioStore } from './scenario-store.js';

const RECORD: ScenarioRecord = {
  concept: 'Туман над портом.',
  content: 'Маяк погас.',
  createdAt: null,
  firstMessage: '',
  id: 'Порт.json',
  name: 'Порт',
  tags: [],
  updatedAt: '2026-11-01T10:00:00.000Z',
};

function storeReading(read: ScenarioStore['read']) {
  return { read: vi.fn<ScenarioStore['read']>(read) };
}

describe('findScenario', () => {
  it('resolves a stored scenario by its id', async () => {
    const scenarioStore = storeReading(() => Promise.resolve(RECORD));

    await expect(findScenario('Порт.json', { scenarioStore })).resolves.toEqual(RECORD);
    expect(scenarioStore.read).toHaveBeenCalledWith('Порт.json');
  });

  it('finds nothing under a missing or a damaged scenario, so a chat bound to it still gets a prompt', async () => {
    const missing = storeReading(() => Promise.resolve(null));
    const damaged = storeReading((id) => Promise.reject(new ScenarioUnreadableError(id)));

    await expect(findScenario('Порт.json', { scenarioStore: missing })).resolves.toBeNull();
    await expect(findScenario('Порт.json', { scenarioStore: damaged })).resolves.toBeNull();
  });

  it('passes on a disk failure instead of hiding it as a missing scenario', async () => {
    const failure = Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    const scenarioStore = storeReading(() => Promise.reject(failure));

    await expect(findScenario('Порт.json', { scenarioStore })).rejects.toBe(failure);
  });
});
