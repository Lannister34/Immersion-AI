import { fieldErrorId } from './field-error-id';

export interface FieldErrorProps {
  children: string;
  fieldId: string;
}

export function FieldError({ children, fieldId }: FieldErrorProps) {
  return (
    <div id={fieldErrorId(fieldId)} role="alert" className="error-line error-line--small mt-4">
      {children}
    </div>
  );
}
