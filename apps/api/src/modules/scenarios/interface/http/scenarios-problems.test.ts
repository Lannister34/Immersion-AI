import { describe, expect, it } from 'vitest';

import { ScenarioNotFoundError } from '../../application/get-scenario.js';
import { scenariosProblems } from './scenarios-problems.js';

describe('scenariosProblems', () => {
  it('answers a missing scenario with 404 scenario_not_found in Russian, without echoing the id', () => {
    expect(scenariosProblems.map(new ScenarioNotFoundError('Таверна у моста'))).toEqual({
      statusCode: 404,
      body: { code: 'scenario_not_found', message: 'Сценарий не найден.' },
    });
  });
});
