import type { z } from 'zod';

import type { IgnoredField } from './ignored-field.js';

export function readStoredField<T>(
  schema: z.ZodType<T>,
  value: unknown,
  field: string,
  ignoredFields: IgnoredField[],
): T | undefined {
  if (value === undefined) return undefined;

  const parsed = schema.safeParse(value);

  if (parsed.success) return parsed.data;

  ignoredFields.push(field);

  return undefined;
}
