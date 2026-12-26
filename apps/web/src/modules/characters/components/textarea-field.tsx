import type { ReactNode } from 'react';

import { Field } from '../../../shared/ui/field';
import type { FieldBinding } from '../../../shared/ui/field-binding';
import { fieldErrorId } from '../../../shared/ui/field-error-id';

export interface TextareaFieldProps {
  action: ReactNode;
  error: string | undefined;
  field: FieldBinding<HTMLTextAreaElement>;
  hint: string;
  id: string;
  label: string;
  maxLength: number | undefined;
  rows: number;
}

export function TextareaField({ action, error, field, hint, id, label, maxLength, rows }: TextareaFieldProps) {
  return (
    <Field action={action} error={error} hint={hint} id={id} label={label}>
      <textarea
        aria-describedby={error ? fieldErrorId(id) : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        className="textarea"
        id={id}
        maxLength={maxLength}
        name={field.name}
        onBlur={field.onBlur}
        onChange={(event) => field.onChange(event.target.value)}
        ref={field.ref}
        rows={rows}
        value={field.value}
      />
    </Field>
  );
}
