import { type FieldError, type FieldErrors, type FieldValues, type Resolver, set } from 'react-hook-form';
import type { z } from 'zod';

import { describeZodIssue } from './zod-issue-message';

function issuesToFieldErrors<TValues extends FieldValues>(issues: readonly z.core.$ZodIssue[]): FieldErrors<TValues> {
  const errors: FieldErrors<TValues> = {};
  const seen = new Set<string>();

  for (const issue of issues) {
    const name = issue.path.map(String).join('.');
    if (seen.has(name)) continue;
    seen.add(name);
    const error: FieldError = { message: describeZodIssue(issue), type: issue.code };
    set(errors, name.length > 0 ? name : 'root', error);
  }

  return errors;
}

export function zodFormResolver<TValues extends FieldValues, TCommand>(
  schema: z.ZodType<TCommand, TValues>,
): Resolver<TValues, unknown, TCommand> {
  return (values) => {
    const result = schema.safeParse(values, { reportInput: true });

    if (result.success) {
      return { errors: {}, values: result.data };
    }

    return { errors: issuesToFieldErrors<TValues>(result.error.issues), values: {} };
  };
}
