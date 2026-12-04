import type { UseFormRegisterReturn } from 'react-hook-form';

import { fieldErrorId } from '../../../shared/ui/field-error-id';
import type { PresetNumberField } from '../view-models/preset-number-fields';

export interface PresetNumberInputProps {
  field: PresetNumberField;
  id: string;
  invalid: boolean;
  onStep: (direction: 1 | -1) => void;
  registration: UseFormRegisterReturn;
}

export function PresetNumberInput({ field, id, invalid, onStep, registration }: PresetNumberInputProps) {
  return (
    <div className="row gap-4" style={{ alignItems: 'center' }}>
      <button
        aria-label={`Уменьшить ${field.label} на ${field.step}`}
        className="btn btn--icon btn--xs"
        onClick={() => onStep(-1)}
        type="button"
      >
        −
      </button>
      <input
        name={registration.name}
        onBlur={registration.onBlur}
        onChange={registration.onChange}
        ref={registration.ref}
        aria-describedby={invalid ? fieldErrorId(id) : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        className="input mono"
        id={id}
        inputMode="decimal"
        title={field.hint}
        type="text"
      />
      <button
        aria-label={`Увеличить ${field.label} на ${field.step}`}
        className="btn btn--icon btn--xs"
        onClick={() => onStep(1)}
        type="button"
      >
        +
      </button>
    </div>
  );
}
