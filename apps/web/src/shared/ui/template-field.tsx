import type { TemplateVariableAlias } from '@immersion/contracts/templates';
import type { ReactNode } from 'react';

import { Field } from './field';
import type { FieldBinding } from './field-binding';
import { fieldErrorId } from './field-error-id';
import { TemplateTextarea } from './template-textarea';

export interface TemplateFieldProps {
  action?: ReactNode;
  disabled?: boolean;
  error: string | undefined;
  field: FieldBinding<HTMLTextAreaElement>;
  hint?: string;
  id: string;
  label: string;
  maxLength: number | undefined;
  placeholder?: string;
  required?: boolean;
  rows: number;
  variables: readonly TemplateVariableAlias[];
}

export function TemplateField({
  action,
  disabled,
  error,
  field,
  hint,
  id,
  label,
  maxLength,
  placeholder,
  required,
  rows,
  variables,
}: TemplateFieldProps) {
  return (
    <Field action={action} error={error} hint={hint} id={id} label={label} required={required}>
      <TemplateTextarea
        aria-describedby={error ? fieldErrorId(id) : undefined}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        id={id}
        maxLength={maxLength}
        name={field.name}
        onBlur={field.onBlur}
        onChange={field.onChange}
        placeholder={placeholder}
        ref={field.ref}
        rows={rows}
        value={field.value}
        variables={variables}
      />
    </Field>
  );
}
