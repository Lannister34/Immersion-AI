import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import { jsonFileImportRefusalMessage } from '../../../../platform/storage/json-file-import-refusal.js';
import {
  InvalidScenarioFileError,
  ScenarioNotFoundError,
  ScenarioUnreadableError,
} from '../../application/scenario-errors.js';

export const scenariosProblems: ProblemTable = createProblemTable(
  problemFor(ScenarioNotFoundError, () => problem(404, 'scenario_not_found', 'Сценарий не найден.')),
  problemFor(ScenarioUnreadableError, () =>
    problem(500, 'scenario_unreadable', 'Файл сценария повреждён, поэтому он не читается и не перезаписывается.'),
  ),
  problemFor(InvalidScenarioFileError, ({ refusal }) =>
    problem(
      400,
      'invalid_scenario_file',
      jsonFileImportRefusalMessage(refusal, { wrongContent: 'Файл сценария должен содержать JSON-объект.' }),
    ),
  ),
);
