import type { UseFormRegisterReturn } from 'react-hook-form';

import { Field } from '../../../shared/ui/field';
import type { PresetNumberField } from '../view-models/preset-number-fields';
import type { ReplyBudgetHint } from '../view-models/reply-budget-hint';
import { PresetNumberInput } from './preset-number-input';

export interface ReplyLimitFieldProps {
  budgetHint: ReplyBudgetHint | null;
  error: string | undefined;
  field: PresetNumberField;
  id: string;
  isUnlimited: boolean;
  limitRegistration: UseFormRegisterReturn;
  onStep: (direction: 1 | -1) => void;
  unlimitedRegistration: UseFormRegisterReturn;
}

export function ReplyLimitField({
  budgetHint,
  error,
  field,
  id,
  isUnlimited,
  limitRegistration,
  onStep,
  unlimitedRegistration,
}: ReplyLimitFieldProps) {
  return (
    <Field
      action={
        <label className="row gap-6" style={{ alignItems: 'center', fontSize: 'var(--fz-xs)' }}>
          <input {...unlimitedRegistration} type="checkbox" />
          Без лимита
        </label>
      }
      error={error}
      id={id}
      label={field.label}
    >
      <div style={{ maxWidth: 260 }}>
        {isUnlimited ? (
          <input autoComplete="off" className="input mono" disabled id={id} placeholder="без лимита" type="text" />
        ) : (
          <PresetNumberInput
            field={field}
            id={id}
            invalid={error !== undefined}
            onStep={onStep}
            registration={limitRegistration}
          />
        )}
      </div>
      {budgetHint && error === undefined ? (
        <span style={{ color: budgetHint.tone === 'warn' ? 'var(--warn)' : 'var(--muted)', fontSize: 'var(--fz-2xs)' }}>
          {budgetHint.text}
        </span>
      ) : null}
    </Field>
  );
}
