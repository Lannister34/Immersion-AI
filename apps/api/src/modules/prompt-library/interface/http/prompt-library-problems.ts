import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import {
  LibraryPromptConflictError,
  LibraryPromptNotFoundError,
  LibraryPromptReadOnlyError,
  LibraryPromptUnreadableError,
} from '../../application/library-prompt-errors.js';

export const promptLibraryProblems: ProblemTable = createProblemTable(
  problemFor(LibraryPromptNotFoundError, () =>
    problem(404, 'library_prompt_not_found', 'Такого промпта в библиотеке нет.'),
  ),
  problemFor(LibraryPromptConflictError, () =>
    problem(409, 'library_prompt_conflict', 'Промпт в библиотеке изменился с тех пор, как его прочитали.'),
  ),
  problemFor(LibraryPromptReadOnlyError, () =>
    problem(409, 'library_prompt_read_only', 'Встроенный промпт нельзя изменить или удалить.'),
  ),
  problemFor(LibraryPromptUnreadableError, () =>
    problem(500, 'library_prompt_unreadable', 'Файл промпта повреждён, поэтому он не читается и не перезаписывается.'),
  ),
);
