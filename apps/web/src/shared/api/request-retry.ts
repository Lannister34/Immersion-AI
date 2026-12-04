import { ApiError } from './api-error';

const MAX_RETRIES = 1;
const FIRST_SERVER_ERROR_STATUS = 500;

function isTransient(error: ApiError): boolean {
  if (error.kind === 'network' || error.kind === 'timeout') {
    return true;
  }
  return error.kind === 'http' && error.statusCode !== null && error.statusCode >= FIRST_SERVER_ERROR_STATUS;
}

export function shouldRetryRequest(failureCount: number, error: unknown): boolean {
  return failureCount < MAX_RETRIES && error instanceof ApiError && isTransient(error);
}
