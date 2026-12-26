import { UpdateSettingsProfileCommandSchema } from '@immersion/contracts/settings';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { useController } from 'react-hook-form';

import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { FieldError } from '../../../shared/ui/field-error';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { TemplateTextarea } from '../../../shared/ui/template-textarea';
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
    <section className="card settings-card" id="prompts">
      <div className="between settings-card__head">
        <h2 className="heading heading--card">System Prompt</h2>
        <span className="note">{trimmedLength > 0 ? `${trimmedLength} символов` : 'шаблон не задан'}</span>
      </div>
      <TemplateTextarea
        aria-describedby={error ? fieldErrorId(TEMPLATE_ID) : undefined}
        aria-invalid={error ? true : undefined}
        className="mono prompt-template-card__input"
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
        variables={TEMPLATE_VARIABLE_ALIASES}
      />
      {error ? <FieldError fieldId={TEMPLATE_ID}>{error}</FieldError> : null}
      <div className="note note--small">
        Шаблон применяется к чатам с персонажем или сценарием, у которых нет собственного system prompt ни в чате, ни в
        карточке. Без шаблона такие чаты получают встроенный промпт: роль персонажа, а для сценария — роль рассказчика.
      </div>
    </section>
  );
}
