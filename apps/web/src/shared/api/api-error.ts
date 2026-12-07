import type { ApiProblem } from '@immersion/contracts/problems';

export type ApiErrorKind =
  | 'aborted'
  | 'contract'
  | 'http'
  | 'invalid-request'
  | 'malformed'
  | 'network'
  | 'problem'
  | 'timeout';

export type ApiMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

export interface ApiErrorIssue {
  message: string;
  path: string;
}

export interface ApiErrorDetails {
  cause?: unknown;
  issues?: readonly ApiErrorIssue[];
  kind: ApiErrorKind;
  method?: ApiMethod | null;
  problem?: ApiProblem | null;
  statusCode?: number | null;
}

export class ApiError extends Error {
  readonly issues: readonly ApiErrorIssue[];
  readonly kind: ApiErrorKind;
  readonly method: ApiMethod | null;
  readonly problem: ApiProblem | null;
  readonly statusCode: number | null;

  constructor(message: string, details: ApiErrorDetails) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = 'ApiError';
    this.issues = details.issues ?? [];
    this.kind = details.kind;
    this.method = details.method ?? null;
    this.problem = details.problem ?? null;
    this.statusCode = details.statusCode ?? null;
  }
}

export function isApiProblem(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.problem?.code === code;
}
