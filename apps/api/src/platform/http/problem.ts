import { type ApiProblem, ApiProblemSchema } from '@immersion/contracts/problems';
import type { ZodType } from 'zod';

export interface Problem {
  readonly statusCode: number;
  readonly body: ApiProblem;
  readonly loggedMessage?: string | undefined;
}

const SERVER_FAULT_STATUS = 500;

export function problem(statusCode: number, code: string, message: string): Problem {
  return { statusCode, body: ApiProblemSchema.parse({ code, message }) };
}

export function isServerFault({ statusCode }: Problem): boolean {
  return statusCode >= SERVER_FAULT_STATUS;
}

export function contractProblem<Body extends ApiProblem>(
  statusCode: number,
  schema: ZodType<Body>,
  body: Body,
): Problem {
  return { statusCode, body: schema.parse(body) };
}
