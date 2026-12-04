import { ApiError } from './api-error';
import { unconfirmedWriteMessage } from './unconfirmed-write-message';

const NON_USER_PROBLEM_CODES: ReadonlySet<string> = new Set([
  'internal_error',
  'invalid_request',
  'payload_too_large',
  'route_not_found',
  'unsupported_media_type',
  'validation_error',
]);

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const unconfirmed = unconfirmedWriteMessage(error);

  if (unconfirmed !== null) {
    return unconfirmed;
  }
  if (error instanceof ApiError && error.problem !== null && !NON_USER_PROBLEM_CODES.has(error.problem.code)) {
    return error.problem.message;
  }
  return fallback;
}
