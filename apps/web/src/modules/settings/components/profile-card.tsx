import { type SettingsOverviewResponse, UpdateSettingsProfileCommandSchema } from '@immersion/contracts/settings';
import { useMemo } from 'react';
import { FormProvider } from 'react-hook-form';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useEntityForm } from '../../../shared/forms/use-entity-form';
import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Field } from '../../../shared/ui/field';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { profileFormSchema } from '../forms/profile-form';
import { toProfileFormValues } from '../forms/profile-form-values';
import { useUpdateSettingsProfile } from '../mutations/use-update-settings-profile';
import { PromptTemplateCard } from './prompt-template-card';
import { ToggleRow } from './toggle-row';

const NAME_MAX_LENGTH = maxLengthOf(UpdateSettingsProfileCommandSchema.shape.userName) ?? undefined;
const PERSONA_MAX_LENGTH = maxLengthOf(UpdateSettingsProfileCommandSchema.shape.userPersona) ?? undefined;

export interface ProfileCardProps {
  data: SettingsOverviewResponse;
}

export function ProfileCard({ data }: ProfileCardProps) {
  const initial = useMemo(
    () => (data.profile.userName.trim() || 'Я').slice(0, 1).toUpperCase(),
    [data.profile.userName],
  );
  const values = useMemo(() => toProfileFormValues(data.profile), [data.profile]);
  const { discard, form, isDirty, rebase, submit } = useEntityForm({ schema: profileFormSchema, values });
  const mutation = useUpdateSettingsProfile({
    onSuccess: (response) => rebase(toProfileFormValues(response.profile)),
  });
  const { errors } = form.formState;
  const nameField = form.register('userName');
  const personaField = form.register('userPersona');
  const languageField = form.register('responseLanguage');

  const onSubmit = submit((command) => mutation.mutate(command));

  const errorMessage = mutation.error ? getApiErrorMessage(mutation.error, 'Не удалось сохранить настройки.') : null;

  return (
    <FormProvider {...form}>
      <form
        className="card"
        id="profile"
        noValidate
        onSubmit={onSubmit}
        style={{ padding: 18, display: 'grid', gap: 14 }}
      >
        <div className="between settings-card__head">
          <h2 style={{ margin: 0, fontSize: 'var(--fz-xl)', fontWeight: 600 }}>Профиль / Persona</h2>
          <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
            как вы представляете себя в чатах
          </span>
        </div>
        <div className="profile-card__identity">
          <div
            className="avatar avatar--96"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--hairline)' }}
          >
            {initial}
          </div>
          <div className="col">
            <Field error={errors.userName?.message} id="profile-user-name" label="Имя">
              <input
                name={nameField.name}
                onBlur={nameField.onBlur}
                onChange={nameField.onChange}
                ref={nameField.ref}
                aria-describedby={errors.userName ? fieldErrorId('profile-user-name') : undefined}
                aria-invalid={errors.userName ? true : undefined}
                autoComplete="off"
                className="input"
                id="profile-user-name"
                maxLength={NAME_MAX_LENGTH}
                placeholder="Например: Миша"
              />
            </Field>
            <Field error={errors.userPersona?.message} id="profile-user-persona" label="Описание персоны">
              <textarea
                name={personaField.name}
                onBlur={personaField.onBlur}
                onChange={personaField.onChange}
                ref={personaField.ref}
                aria-describedby={errors.userPersona ? fieldErrorId('profile-user-persona') : undefined}
                aria-invalid={errors.userPersona ? true : undefined}
                autoComplete="off"
                className="textarea"
                id="profile-user-persona"
                maxLength={PERSONA_MAX_LENGTH}
                placeholder="Как модель должна представлять пользователя"
                rows={4}
              />
            </Field>
          </div>
        </div>
        <div className="divider" />
        <div className="settings-card__pair">
          <Field error={errors.responseLanguage?.message} id="profile-response-language" label="Язык ответа модели">
            <select
              name={languageField.name}
              onBlur={languageField.onBlur}
              onChange={languageField.onChange}
              ref={languageField.ref}
              autoComplete="off"
              className="input"
              id="profile-response-language"
            >
              <option value="ru">RU</option>
              <option value="en">EN</option>
              <option value="none">не задавать</option>
            </select>
          </Field>
        </div>
        <div className="divider" />
        <div className="col gap-12">
          <ToggleRow
            hint="токены приходят по мере генерации"
            id="profile-streaming"
            label="Стриминг ответа"
            registration={form.register('streamingEnabled')}
          />
          <ToggleRow
            hint="отдельный блок «размышления» под ответом"
            id="profile-thinking"
            label="Показывать reasoning"
            registration={form.register('thinkingEnabled')}
          />
          <ToggleRow
            hint="текст в *звёздочках* показывается курсивом"
            id="profile-actions-italic"
            label="Действия курсивом"
            registration={form.register('actionsItalic')}
          />
          <ToggleRow
            hint="реплики в кавычках выделяются цветом"
            id="profile-quotes-highlighted"
            label="Подсветка речи"
            registration={form.register('quotesHighlighted')}
          />
        </div>
        {errorMessage ? <ErrorBanner>{errorMessage}</ErrorBanner> : null}
        <div className="row gap-8" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>
          {mutation.isSuccess && !isDirty ? (
            <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
              сохранено
            </span>
          ) : null}
          <button className="btn" disabled={!isDirty || mutation.isPending} onClick={discard} type="button">
            Отменить
          </button>
          <button className="btn btn--primary" disabled={!isDirty || mutation.isPending} type="submit">
            {mutation.isPending ? 'Сохраняем…' : 'Сохранить профиль'}
          </button>
        </div>
      </form>
      <PromptTemplateCard disabled={mutation.isPending} />
    </FormProvider>
  );
}
