import { UpdateSettingsProfileCommandSchema } from '@immersion/contracts/settings';
import { useController } from 'react-hook-form';

import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { FieldError } from '../../../shared/ui/field-error';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import type { ProfileFormValues } from '../forms/profile-form';

const TEMPLATE_ID = 'profile-system-prompt-template';
const TEMPLATE_MAX_LENGTH = maxLengthOf(UpdateSettingsProfileCommandSchema.shape.systemPromptTemplate) ?? undefined;

export interface PromptTemplateCardProps {
  disabled?: boolean;
}

export function PromptTemplateCard({ disabled }: PromptTemplateCardProps) {
  const { field, fieldState } = useController<ProfileFormValues, 'systemPromptTemplate'>({
    name: 'systemPromptTemplate',
  });
  const error = fieldState.error?.message;
  const trimmedLength = field.value.trim().length;

  return (
    <section className="card" id="prompts" style={{ padding: 18, display: 'grid', gap: 14 }}>
      <div className="between settings-card__head">
        <h2 style={{ margin: 0, fontSize: 'var(--fz-xl)', fontWeight: 600 }}>System Prompt</h2>
        <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
          {trimmedLength > 0 ? `${trimmedLength} символов` : 'шаблон не задан'}
        </span>
      </div>
      <textarea
        aria-describedby={error ? fieldErrorId(TEMPLATE_ID) : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        className="textarea mono prompt-template-card__input"
        disabled={disabled}
        id={TEMPLATE_ID}
        maxLength={TEMPLATE_MAX_LENGTH}
        name={field.name}
        onBlur={field.onBlur}
        onChange={field.onChange}
        placeholder="Например: Reply as {{char}} and do not speak for {{user}}."
        ref={field.ref}
        rows={10}
        value={field.value}
      />
      {error ? <FieldError fieldId={TEMPLATE_ID}>{error}</FieldError> : null}
      <div className="muted" style={{ fontSize: 'var(--fz-2xs)' }}>
        Шаблон применяется ко всем чатам, у которых не задан собственный system prompt.
      </div>
    </section>
  );
}
