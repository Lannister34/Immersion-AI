import { describe, expect, it } from 'vitest';

import {
  InvalidScenarioFileError,
  ScenarioNotFoundError,
  ScenarioUnreadableError,
} from '../../application/scenario-errors.js';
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

  it.each([
    ['empty', 'Файл пуст.'],
    ['invalid_utf8', 'Файл не в кодировке UTF-8.'],
    ['invalid_json', 'Файл не является JSON.'],
    ['not_an_object', 'Файл сценария должен содержать JSON-объект.'],
    ['schema_mismatch', 'Файл сценария должен содержать JSON-объект.'],
    ['too_deep', 'В файле больше 64 уровней вложенности — импорт невозможен.'],
    ['too_large', 'В библиотеке файл занял бы больше 30 МБ — импорт невозможен.'],
  ] as const)('answers an imported file refused as %s with 400 invalid_scenario_file and the reason in Russian', (refusal, message) => {
    expect(scenariosProblems.map(new InvalidScenarioFileError(refusal))).toEqual({
      statusCode: 400,
      body: { code: 'invalid_scenario_file', message },
    });
  });
});
