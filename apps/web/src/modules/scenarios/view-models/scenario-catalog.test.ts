import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { describe, expect, it } from 'vitest';

import { SCENARIO_ORDER, searchScenarios } from './scenario-catalog';

const HARBOUR: ScenarioSummaryDto = {
  concept: 'Контрабанда в порту.',
  createdAt: null,
  id: 'harbour.json',
  name: 'Ночь 10',
  preview: 'Контрабанда в порту.',
  tags: ['нуар'],
  updatedAt: '2026-10-01T09:00:00.000Z',
};
const FOREST: ScenarioSummaryDto = {
  concept: null,
  createdAt: null,
  id: 'forest.json',
  name: 'Ночь 2',
  preview: 'Тёмный лес шумит.',
  tags: [],
  updatedAt: '2026-10-02T09:00:00.000Z',
};
const BARE: ScenarioSummaryDto = { ...FOREST, id: 'bare.json', name: 'Пустой', preview: null };

describe('searchScenarios', () => {
  it.each([
    ['its name', 'ночь 1', HARBOUR],
    ['its concept', 'контрабанда', HARBOUR],
    ['a tag', 'НУАР', HARBOUR],
    ['the text its card shows in place of a missing concept', 'темный', FOREST],
  ])('finds a scenario by %s', (_case, query, expected) => {
    expect(searchScenarios([FOREST, BARE, HARBOUR], query)).toEqual([expected]);
  });

  it('does not match the word null for a scenario without a concept or preview', () => {
    expect(searchScenarios([BARE], 'null')).toEqual([]);
  });
});

describe('SCENARIO_ORDER', () => {
  it('orders by name with numbers by value', () => {
    expect([HARBOUR, FOREST].sort(SCENARIO_ORDER.name)).toEqual([FOREST, HARBOUR]);
  });

  it('orders by the last change, newest first', () => {
    expect([HARBOUR, FOREST].sort(SCENARIO_ORDER.updated)).toEqual([FOREST, HARBOUR]);
  });
});
