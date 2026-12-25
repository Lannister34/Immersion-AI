import { fieldErrorId } from './field-error-id';

export interface FieldErrorProps {
  children: string;
  fieldId: string;
}

export function FieldError({ children, fieldId }: FieldErrorProps) {
  return (
    <div
      id={fieldErrorId(fieldId)}
      role="alert"
      style={{ color: 'var(--danger)', fontSize: 'var(--fz-2xs)', marginTop: 4 }}
    >
      {children}
    </div>
  );
}
