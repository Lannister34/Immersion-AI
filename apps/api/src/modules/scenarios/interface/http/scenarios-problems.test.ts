import { describe, expect, it } from 'vitest';

import { ScenarioNotFoundError, ScenarioUnreadableError } from '../../application/scenario-errors.js';
import { scenariosProblems } from './scenarios-problems.js';

describe('scenariosProblems', () => {
  it('answers a missing scenario with 404 scenario_not_found in Russian, without echoing the id', () => {
    expect(scenariosProblems.map(new ScenarioNotFoundError('Таверна у моста'))).toEqual({
      statusCode: 404,
      body: { code: 'scenario_not_found', message: 'Сценарий не найден.' },
    });
  });

  it('answers a damaged scenario file with 500 scenario_unreadable in Russian, without echoing the id', () => {
    expect(scenariosProblems.map(new ScenarioUnreadableError('Таверна у моста'))).toEqual({
      statusCode: 500,
      body: {
        code: 'scenario_unreadable',
        message: 'Файл сценария повреждён, поэтому он не читается и не перезаписывается.',
      },
    });
  });
});
