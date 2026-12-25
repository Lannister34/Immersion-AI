import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import { LorebookNotFoundError, LorebookUnreadableError } from '../../application/lorebook-errors.js';

export const lorebooksProblems: ProblemTable = createProblemTable(
  problemFor(LorebookNotFoundError, () => problem(404, 'lorebook_not_found', 'Лорбук не найден.')),
  problemFor(LorebookUnreadableError, () =>
    problem(500, 'lorebook_unreadable', 'Файл лорбука повреждён, поэтому он не читается и не перезаписывается.'),
  ),
);
