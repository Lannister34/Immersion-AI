import { type ApiProblem, ApiProblemSchema } from '@immersion/contracts/problems';
import type { ZodError, ZodType } from 'zod';

import { ApiError, type ApiErrorIssue } from './api-error';

function issuesOf(error: ZodError): ApiErrorIssue[] {
  return error.issues.map((issue) => ({ message: issue.message, path: issue.path.map(String).join('.') }));
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: unknown } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, error };
  }
}

export function encodeRequestBody(label: string, request: ZodType, body: unknown): string {
  const parsed = request.safeParse(body);

  if (!parsed.success) {
    throw new ApiError(`${label} was not sent: its body breaks the request contract.`, {
      cause: parsed.error,
      issues: issuesOf(parsed.error),
      kind: 'invalid-request',
    });
  }

  return JSON.stringify(parsed.data);
}

export function decodeResponseBody<T>(label: string, statusCode: number, text: string, response: ZodType<T>): T {
  const payload = parseJson(text);

  if (!payload.ok) {
    throw new ApiError(`${label} answered ${statusCode} with a body that is not JSON.`, {
      cause: payload.error,
      kind: 'malformed',
      statusCode,
    });
  }

  const parsed = response.safeParse(payload.value);

  if (!parsed.success) {
    throw new ApiError(`${label} answered ${statusCode} with a body that breaks the response contract.`, {
      cause: parsed.error,
      issues: issuesOf(parsed.error),
      kind: 'contract',
      statusCode,
    });
  }

  return parsed.data;
}

export function readProblem(text: string): ApiProblem | null {
  const payload = parseJson(text);
  const problem = payload.ok ? ApiProblemSchema.safeParse(payload.value) : null;

  return problem?.success ? problem.data : null;
}
