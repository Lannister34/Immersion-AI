import { UpdateSettingsProfileCommandSchema } from '@immersion/contracts/settings';
import { useController } from 'react-hook-form';

import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { templateVariablesExcept } from '../../../shared/lib/template-variables-except';
import { Field } from '../../../shared/ui/field';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { TemplateTextarea } from '../../../shared/ui/template-textarea';
import type { ProfileFormValues } from '../forms/profile-form';

const PERSONA_ID = 'profile-user-persona';
const PERSONA_MAX_LENGTH = maxLengthOf(UpdateSettingsProfileCommandSchema.shape.userPersona) ?? undefined;
const PERSONA_VARIABLES = templateVariablesExcept('userPersona');

export function PersonaField() {
  const { field, fieldState } = useController<ProfileFormValues, 'userPersona'>({ name: 'userPersona' });
  const error = fieldState.error?.message;

  return (
    <Field error={error} id={PERSONA_ID} label="Описание персоны">
      <TemplateTextarea
        aria-describedby={error ? fieldErrorId(PERSONA_ID) : undefined}
        aria-invalid={error ? true : undefined}
        id={PERSONA_ID}
        maxLength={PERSONA_MAX_LENGTH}
        name={field.name}
        onBlur={field.onBlur}
        onChange={field.onChange}
        placeholder="Как модель должна представлять пользователя"
        ref={field.ref}
        rows={4}
        value={field.value}
        variables={PERSONA_VARIABLES}
      />
    </Field>
  );
}
