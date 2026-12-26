import { describe, expect, it } from 'vitest';

import { toScenarioDetailDto, toScenarioSummaryDto } from './scenario-dto.js';
import type { ScenarioRecord } from './scenario-store.js';

const DRAGON = '\u{1F409}';
const RECORD: ScenarioRecord = {
  concept: 'Туман над портом.',
  content: 'Маяк погас.',
  createdAt: null,
  firstMessage: 'Кто здесь?',
  id: 'Порт.json',
  name: 'Порт',
  tags: ['море'],
  updatedAt: '2026-11-01T10:00:00.000Z',
};

describe('scenario DTOs', () => {
  it('the detail carries every field of the scenario', () => {
    expect(toScenarioDetailDto(RECORD)).toEqual(RECORD);
  });

  it('the summary previews the concept and carries neither the scene nor the greeting', () => {
    expect(toScenarioSummaryDto(RECORD)).toEqual({
      concept: 'Туман над портом.',
      createdAt: null,
      id: 'Порт.json',
      name: 'Порт',
      preview: 'Туман над портом.',
      tags: ['море'],
      updatedAt: '2026-11-01T10:00:00.000Z',
    });
  });

  it('without a concept the preview is the start of the scene and never splits a surrogate pair', () => {
    const content = `Я${DRAGON.repeat(300)}`;

    expect(toScenarioSummaryDto({ ...RECORD, concept: '', content })).toMatchObject({
      concept: null,
      preview: `Я${DRAGON.repeat(239)}`,
    });
  });

  it('an empty scenario has no preview', () => {
    expect(toScenarioSummaryDto({ ...RECORD, concept: '', content: '' })).toMatchObject({
      concept: null,
      preview: null,
    });
  });
});
