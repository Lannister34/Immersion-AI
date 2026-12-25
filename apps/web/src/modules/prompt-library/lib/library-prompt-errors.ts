import { ApiError, isApiProblem } from '../../../shared/api/api-error';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';

const MESSAGES_BY_CODE: Readonly<Record<string, string>> = {
  library_prompt_conflict: 'Промпт в библиотеке изменился, пока вы его правили.',
  library_prompt_not_found: 'Такого промпта в библиотеке больше нет.',
  library_prompt_read_only: 'Встроенный промпт нельзя изменить или удалить — сделайте копию.',
  library_prompt_unreadable: 'Файл промпта повреждён, поэтому он не перезаписывается.',
};

export function libraryPromptErrorMessage(error: unknown, fallback: string): string {
  const ownWording =
    error instanceof ApiError && error.problem !== null ? MESSAGES_BY_CODE[error.problem.code] : undefined;

  return ownWording ?? getApiErrorMessage(error, fallback);
}

export function isLibraryPromptConflict(error: unknown): boolean {
  return isApiProblem(error, 'library_prompt_conflict');
}

export function isLibraryPromptMissing(error: unknown): boolean {
  return isApiProblem(error, 'library_prompt_not_found');
}
