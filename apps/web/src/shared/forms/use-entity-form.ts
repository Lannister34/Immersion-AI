import { type BaseSyntheticEvent, useCallback, useMemo, useRef } from 'react';
import { type FieldValues, type UseFormReturn, useForm } from 'react-hook-form';
import type { z } from 'zod';

import { structurallyEqual } from '../lib/structurally-equal';
import { zodFormResolver } from './zod-form-resolver';

export interface EntityFormConfig<TValues extends FieldValues, TCommand> {
  schema: z.ZodType<TCommand, TValues>;
  values: TValues;
}

export interface EntityForm<TValues extends FieldValues, TCommand> {
  adopt: (saved: TValues) => void;
  discard: () => void;
  form: UseFormReturn<TValues, unknown, TCommand>;
  isDirty: boolean;
  rebase: (saved: TValues) => TValues | null;
  restore: (edited: TValues) => void;
  submit: (send: (command: TCommand) => void) => (event?: BaseSyntheticEvent) => Promise<void>;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keepLaterEdits(saved: unknown, submitted: unknown, current: unknown): unknown {
  if (structurallyEqual(current, submitted)) return saved;
  if (!isRecord(saved) || !isRecord(submitted) || !isRecord(current)) return current;

  const merged = Object.entries(current).map(([key, value]) => [
    key,
    keepLaterEdits(saved[key], submitted[key], value),
  ]);
  return { ...saved, ...Object.fromEntries(merged) };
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
  const { getValues, handleSubmit, reset } = form;
  const submittedRef = useRef<TValues | null>(null);
  const submit = useCallback(
    (send: (command: TCommand) => void) =>
      handleSubmit((command) => {
        submittedRef.current = structuredClone(getValues());
        send(command);
      }),
    [getValues, handleSubmit],
  );
  const adopt = useCallback(
    (saved: TValues) => {
      submittedRef.current = null;
      reset(saved, { keepDirtyValues: false });
    },
    [reset],
  );
  const restore = useCallback(
    (edited: TValues) => reset(edited, { keepDefaultValues: true, keepDirtyValues: false }),
    [reset],
  );
  const rebase = useCallback(
    (saved: TValues) => {
      const submitted = submittedRef.current;
      const next = submitted ? (keepLaterEdits(saved, submitted, getValues()) as TValues) : saved;
      adopt(saved);
      if (!structurallyEqual(next, saved)) restore(next);
      return commandsDiffer(schema, next, saved) ? next : null;
    },
    [adopt, getValues, restore, schema],
  );
  const discard = useCallback(() => reset(undefined, { keepDirtyValues: false }), [reset]);

  return { adopt, discard, form, isDirty, rebase, restore, submit };
}
