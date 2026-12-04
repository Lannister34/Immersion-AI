import { ApiError } from '../shared/api/api-error';

export function apiProblemError(statusCode: number, code: string, message: string): ApiError {
  return new ApiError(`The server answered ${statusCode} ${code}.`, {
    kind: 'problem',
    problem: { code, message },
    statusCode,
  });
}
