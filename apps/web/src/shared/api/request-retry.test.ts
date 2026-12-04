import { describe, expect, it } from 'vitest';

import { apiProblemError } from '../../test-support/api-problem-error';
import { ApiError, type ApiErrorKind } from './api-error';
import { shouldRetryRequest } from './request-retry';

function failure(kind: ApiErrorKind, statusCode: number | null = null): ApiError {
  return new ApiError(`GET /api/chats failed as ${kind}.`, { kind, method: 'GET', statusCode });
}

describe('shouldRetryRequest', () => {
  it('does not retry a 404 problem', () => {
    expect(shouldRetryRequest(0, apiProblemError(404, 'chat_not_found', 'Чат не найден.'))).toBe(false);
  });

  it.each([
    ['a 409 problem', apiProblemError(409, 'chat_title_conflict', 'Чат уже переименовали.')],
    ['a 400 validation problem', apiProblemError(400, 'validation_error', 'Invalid resource identifier.')],
    ['a 429 without a problem body', failure('http', 429)],
  ])('does not retry %s', (_name, error) => {
    expect(shouldRetryRequest(0, error)).toBe(false);
  });

  it('retries a network failure once', () => {
    expect(shouldRetryRequest(0, failure('network'))).toBe(true);
    expect(shouldRetryRequest(1, failure('network'))).toBe(false);
  });

  it('retries a timeout once', () => {
    expect(shouldRetryRequest(0, failure('timeout'))).toBe(true);
    expect(shouldRetryRequest(1, failure('timeout'))).toBe(false);
  });

  it('retries a 5xx answer without a problem body once', () => {
    expect(shouldRetryRequest(0, failure('http', 502))).toBe(true);
    expect(shouldRetryRequest(1, failure('http', 502))).toBe(false);
  });

  it.each([
    [
      'a 503 storage_file_busy problem, which the server already retried',
      apiProblemError(503, 'storage_file_busy', 'Файл занят другой программой, поэтому изменения не сохранены.'),
    ],
    ['an internal_error problem', apiProblemError(500, 'internal_error', 'Unexpected error.')],
  ])('does not retry %s', (_name, error) => {
    expect(shouldRetryRequest(0, error)).toBe(false);
  });

  it.each<ApiErrorKind>([
    'contract',
    'malformed',
    'invalid-request',
    'aborted',
  ])('does not retry a %s error', (kind) => {
    expect(shouldRetryRequest(0, failure(kind, kind === 'contract' || kind === 'malformed' ? 200 : null))).toBe(false);
  });

  it('does not retry an error that did not come from the API client', () => {
    expect(shouldRetryRequest(0, new TypeError('Cannot read properties of undefined'))).toBe(false);
  });
});
