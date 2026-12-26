import { InvalidPromptTemplateError } from '@immersion/domain/prompting';
import { describe, expect, it, vi } from 'vitest';

import { updateScenario } from './save-scenario.js';
import { ScenarioNotFoundError } from './scenario-errors.js';
import type { ScenarioFields, ScenarioStore } from './scenario-store.js';

const MALFORMED = '{{#if user}}Привет';
const FIELDS: ScenarioFields = { concept: '', content: 'Маяк погас.', firstMessage: '', name: 'Порт', tags: [] };

function storeHolding(stored: ScenarioFields) {
  return {
    update: vi.fn<ScenarioStore['update']>((id, change) =>
      Promise.resolve().then(() => ({
        ...change(stored),
        createdAt: null,
        id,
        updatedAt: '2026-11-01T10:00:00.000Z',
      })),
    ),
  };
}

describe('updateScenario', () => {
  it('rejects an update of a missing scenario', async () => {
    const scenarioStore = { update: vi.fn<ScenarioStore['update']>(() => Promise.resolve(null)) };

    await expect(updateScenario('Нет такого.json', FIELDS, { scenarioStore })).rejects.toBeInstanceOf(
      ScenarioNotFoundError,
    );
  });

  it('judges a malformed greeting by the one stored when the write runs', async () => {
    const malformed = { ...FIELDS, firstMessage: MALFORMED };

    await expect(
      updateScenario('Порт.json', malformed, { scenarioStore: storeHolding(malformed) }),
    ).resolves.toMatchObject({ firstMessage: MALFORMED });
    await expect(
      updateScenario('Порт.json', malformed, { scenarioStore: storeHolding(FIELDS) }),
    ).rejects.toBeInstanceOf(InvalidPromptTemplateError);
  });
});
