import { useCallback, useMemo } from 'react';
import { type FieldValues, type UseFormReturn, useForm } from 'react-hook-form';
import type { z } from 'zod';

import { zodFormResolver } from './zod-form-resolver';

export interface EntityFormConfig<TValues extends FieldValues, TCommand> {
  schema: z.ZodType<TCommand, TValues>;
  values: TValues;
}

export interface EntityForm<TValues extends FieldValues, TCommand> {
  discard: () => void;
  form: UseFormReturn<TValues, unknown, TCommand>;
  isDirty: boolean;
  rebase: (values: TValues) => void;
}

function structurallyEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;

  const leftEntries = Object.entries(left);
  const rightRecord = right as Record<string, unknown>;

  return (
    leftEntries.length === Object.keys(right).length &&
    leftEntries.every(([key, value]) => key in rightRecord && structurallyEqual(value, rightRecord[key]))
  );
}

function commandsDiffer<TValues extends FieldValues, TCommand>(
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

export function useEntityForm<TValues extends FieldValues, TCommand>({
  schema,
  values,
}: EntityFormConfig<TValues, TCommand>): EntityForm<TValues, TCommand> {
  const resolver = useMemo(() => zodFormResolver(schema), [schema]);
  const form = useForm<TValues, unknown, TCommand>({
    mode: 'onTouched',
    resetOptions: { keepDirtyValues: true },
    resolver,
    values,
  });
  const current = form.watch();
  const baseline = form.formState.defaultValues ?? values;
  const isDirty = commandsDiffer(schema, current, baseline);
  const { reset } = form;
  const rebase = useCallback((next: TValues) => reset(next, { keepDirtyValues: false }), [reset]);
  const discard = useCallback(() => reset(undefined, { keepDirtyValues: false }), [reset]);

  return { discard, form, isDirty, rebase };
}
