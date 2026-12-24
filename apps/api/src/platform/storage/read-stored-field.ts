import type { z } from 'zod';

export function readStoredField<T>(
  schema: z.ZodType<T>,
  value: unknown,
  field: string,
  ignoredFields: string[],
): T | undefined {
  if (value === undefined) return undefined;

  const parsed = schema.safeParse(value);

  if (parsed.success) return parsed.data;

  ignoredFields.push(field);

  return undefined;
}
