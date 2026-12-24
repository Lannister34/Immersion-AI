import type { UseFormRegisterReturn } from 'react-hook-form';

export interface ToggleRowProps {
  hint: string;
  id: string;
  label: string;
  registration: UseFormRegisterReturn;
}

export function ToggleRow({ hint, id, label, registration }: ToggleRowProps) {
  return (
    <label className="between" htmlFor={id} style={{ cursor: 'pointer' }}>
      <div>
        <strong>{label}</strong>
        <div className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
          {hint}
        </div>
      </div>
      <input {...registration} id={id} type="checkbox" />
    </label>
  );
}
