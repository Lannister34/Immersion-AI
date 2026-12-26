import type { UseFormRegisterReturn } from 'react-hook-form';

export interface ToggleRowProps {
  hint: string;
  id: string;
  label: string;
  registration: UseFormRegisterReturn;
}

export function ToggleRow({ hint, id, label, registration }: ToggleRowProps) {
  return (
    <label className="between settings-card__toggle" htmlFor={id}>
      <div>
        <strong>{label}</strong>
        <div className="note">{hint}</div>
      </div>
      <input {...registration} id={id} type="checkbox" />
    </label>
  );
}
