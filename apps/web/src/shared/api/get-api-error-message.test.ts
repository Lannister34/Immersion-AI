import { describe, expect, it } from 'vitest';

import { apiProblemError as problemError } from '../../test-support/api-problem-error';
import { ApiError, type ApiErrorKind } from './api-error';
import { getApiErrorMessage } from './get-api-error-message';

const FALLBACK = 'Не удалось сохранить персонажа.';

describe('getApiErrorMessage', () => {
  it('shows the server message for a problem', () => {
    const error = problemError(409, 'generation_provider_unavailable', 'Встроенный сервер не запущен.');

    expect(getApiErrorMessage(error, FALLBACK)).toBe('Встроенный сервер не запущен.');
  });

  it('an internal_error problem shows the fallback, not the English Unexpected error.', () => {
    expect(getApiErrorMessage(problemError(500, 'internal_error', 'Unexpected error.'), FALLBACK)).toBe(FALLBACK);
  });

  it.each([
    ['route_not_found', 'Route GET /api/x not found.'],
    ['invalid_request', 'Тело запроса не является корректным JSON.'],
    ['payload_too_large', 'Тело запроса слишком большое.'],
    ['unsupported_media_type', 'Тип содержимого запроса не поддерживается.'],
    ['validation_error', 'Invalid resource identifier.'],
  ])('a %s platform problem shows the fallback', (code, message) => {
    expect(getApiErrorMessage(problemError(400, code, message), FALLBACK)).toBe(FALLBACK);
  });

  it.each([
    [400, 'runtime_model_not_found', 'Файл модели не найден: D:/Модели/Удалённая-модель-Q4_K_M.gguf'],
    [
      400,
      'runtime_projector_not_found',
      'Файл мультимодального проектора (mmproj) не найден: D:/Модели/mmproj-F16.gguf',
    ],
    [
      503,
      'storage_file_busy',
      'Файл занят другой программой, и записать его не удалось. Повторите попытку через несколько секунд.',
    ],
  ])('a %i %s problem shows its server message', (status, code, message) => {
    expect(getApiErrorMessage(problemError(status, code, message), FALLBACK)).toBe(message);
  });

  it('a mapped 502 problem shows its server message', () => {
    const error = problemError(502, 'runtime_install_failed', 'Не удалось скачать llama-b8766-bin-win-cpu-x64.zip.');

    expect(getApiErrorMessage(error, FALLBACK)).toBe('Не удалось скачать llama-b8766-bin-win-cpu-x64.zip.');
  });

  it.each<ApiErrorKind>([
    'http',
    'network',
    'timeout',
    'aborted',
    'malformed',
    'contract',
    'invalid-request',
  ])('shows the fallback for a %s failure', (kind) => {
    const error = new ApiError('GET /api/characters answered HTTP 500.', { kind, statusCode: 500 });

    expect(getApiErrorMessage(error, FALLBACK)).toBe(FALLBACK);
  });

  it('shows the fallback for a plain Error', () => {
    expect(getApiErrorMessage(new Error('[{"code":"too_small"}]'), FALLBACK)).toBe(FALLBACK);
  });
});
