import type { ReactNode } from 'react';

import { Field } from './field';
import type { FieldBinding } from './field-binding';
import { fieldErrorId } from './field-error-id';

export interface TextFieldProps {
  action?: ReactNode;
  disabled?: boolean;
  error: string | undefined;
  field: FieldBinding<HTMLInputElement>;
  hint?: string;
  id: string;
  label: string;
  maxLength?: number | undefined;
  placeholder?: string;
  readOnly?: boolean;
  required?: boolean;
}

export function TextField({
  action,
  disabled,
  error,
  field,
  hint,
  id,
  label,
  maxLength,
  placeholder,
  readOnly,
  required,
}: TextFieldProps) {
  return (
    <Field action={action} error={error} hint={hint} id={id} label={label} required={required}>
      <input
        aria-describedby={error ? fieldErrorId(id) : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        className="input"
        disabled={disabled}
        id={id}
        maxLength={maxLength}
        name={field.name}
        onBlur={field.onBlur}
        onChange={(event) => field.onChange(event.target.value)}
        placeholder={placeholder}
        readOnly={readOnly}
        ref={field.ref}
        value={field.value}
      />
    </Field>
  );
}
