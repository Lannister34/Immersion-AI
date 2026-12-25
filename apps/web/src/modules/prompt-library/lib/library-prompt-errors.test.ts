import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../shared/api/api-error';
import { apiProblemError } from '../../../test-support/api-problem-error';
import { libraryPromptErrorMessage } from './library-prompt-errors';

const FALLBACK = 'Не удалось сохранить промпт.';

describe('libraryPromptErrorMessage', () => {
  it('names a known library problem', () => {
    const error = apiProblemError(409, 'library_prompt_conflict', 'Prompt changed.');

    expect(libraryPromptErrorMessage(error, FALLBACK)).toBe('Промпт в библиотеке изменился, пока вы его правили.');
  });

  it('a timed-out save asks the user to check whether it took effect', () => {
    const error = new ApiError('PUT /api/prompt-library/p-1 timed out after 30000 ms.', {
      kind: 'timeout',
      method: 'PUT',
    });

    expect(libraryPromptErrorMessage(error, FALLBACK)).toBe(
      'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
    );
  });

  it('shows what the server says about a problem the library has no wording of its own for', () => {
    const message = 'Ошибка в поле «Текст промпта» в библиотеке: блок {{#if …}} не закрыт — добавьте {{/if}}.';

    expect(libraryPromptErrorMessage(apiProblemError(422, 'invalid_prompt_template', message), FALLBACK)).toBe(message);
  });

  it('keeps the fallback for a problem whose message is not written for the user', () => {
    expect(libraryPromptErrorMessage(apiProblemError(500, 'internal_error', 'Unexpected error.'), FALLBACK)).toBe(
      FALLBACK,
    );
  });

  it('any other failure shows the fallback', () => {
    expect(libraryPromptErrorMessage(new ApiError('GET failed.', { kind: 'network', method: 'GET' }), FALLBACK)).toBe(
      FALLBACK,
    );
  });
});
