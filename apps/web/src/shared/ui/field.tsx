import type { ReactNode } from 'react';

import { FieldError } from './field-error';

export interface FieldProps {
  action?: ReactNode;
  children: ReactNode;
  error?: string | undefined;
  hint?: string | undefined;
  id: string;
  label: string;
  required?: boolean | undefined;
}

export function Field({ action, children, error, hint, id, label, required }: FieldProps) {
  return (
    <div className="field">
      <div className="between">
        <label htmlFor={id}>
          <span>
            {label}
            {required ? <span className="field__required"> *</span> : null}
          </span>
        </label>
        {action}
      </div>
      {children}
      {hint ? <div className="note note--small mt-4">{hint}</div> : null}
      {error ? <FieldError fieldId={id}>{error}</FieldError> : null}
    </div>
  );
}
