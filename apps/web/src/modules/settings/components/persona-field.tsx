import { UpdateSettingsProfileCommandSchema } from '@immersion/contracts/settings';
import { useController } from 'react-hook-form';

import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { templateVariablesExcept } from '../../../shared/lib/template-variables-except';
import { TemplateField } from '../../../shared/ui/template-field';
import type { ProfileFormValues } from '../forms/profile-form';

const PERSONA_ID = 'profile-user-persona';
const PERSONA_MAX_LENGTH = maxLengthOf(UpdateSettingsProfileCommandSchema.shape.userPersona) ?? undefined;
const PERSONA_VARIABLES = templateVariablesExcept('userPersona');

export function PersonaField() {
  const { field, fieldState } = useController<ProfileFormValues, 'userPersona'>({ name: 'userPersona' });

  return (
    <TemplateField
      error={fieldState.error?.message}
      field={field}
      id={PERSONA_ID}
      label="Описание персоны"
      maxLength={PERSONA_MAX_LENGTH}
      placeholder="Как модель должна представлять пользователя"
      rows={4}
      variables={PERSONA_VARIABLES}
    />
  );
}
