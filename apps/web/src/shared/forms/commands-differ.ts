import type { z } from 'zod';

import { structurallyEqual } from '../lib/structurally-equal';

export function commandsDiffer<TValues, TCommand>(
  schema: z.ZodType<TCommand, TValues>,
  current: unknown,
  baseline: unknown,
): boolean {
  const currentCommand = schema.safeParse(current);
  const baselineCommand = schema.safeParse(baseline);

  if (currentCommand.success && baselineCommand.success) {
    return !structurallyEqual(currentCommand.data, baselineCommand.data);
  }

  return !structurallyEqual(current, baseline);
}
