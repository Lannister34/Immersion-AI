import { describe, expect, it } from 'vitest';

import { apiProblemError } from '../../test-support/api-problem-error';
import { ApiError, type ApiErrorKind, type ApiMethod } from './api-error';
import { unconfirmedWriteMessage } from './unconfirmed-write-message';

const CHECK_WHETHER_IT_TOOK_EFFECT =
  'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.';

function failure(kind: ApiErrorKind, method: ApiMethod | null): ApiError {
  return new ApiError(`${method ?? 'A request'} failed as ${kind}.`, { kind, method });
}

describe('unconfirmedWriteMessage', () => {
  it.each<ApiMethod>([
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
  ])('a timed-out %s asks the user to check whether it took effect', (method) => {
    expect(unconfirmedWriteMessage(failure('timeout', method))).toBe(CHECK_WHETHER_IT_TOOK_EFFECT);
  });

  it('a timed-out GET changed nothing, so it has no such message', () => {
    expect(unconfirmedWriteMessage(failure('timeout', 'GET'))).toBeNull();
  });

  it.each<ApiErrorKind>([
    'network',
    'aborted',
    'http',
    'malformed',
  ])('a POST that failed as %s has no such message', (kind) => {
    expect(unconfirmedWriteMessage(failure(kind, 'POST'))).toBeNull();
  });

  it('a problem answer is not a timeout', () => {
    expect(unconfirmedWriteMessage(apiProblemError(504, 'gateway_timeout', 'Шлюз не ответил.'))).toBeNull();
  });

  it('a timeout without a known method has no such message', () => {
    expect(unconfirmedWriteMessage(failure('timeout', null))).toBeNull();
  });
});
