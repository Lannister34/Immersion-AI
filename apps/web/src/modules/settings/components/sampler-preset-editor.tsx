import { SamplerPresetInputSchema, type SamplerPresetSummary } from '@immersion/contracts/settings';
import { type ReactNode, useMemo } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useEntityForm } from '../../../shared/forms/use-entity-form';
import { maxLengthOf } from '../../../shared/lib/schema-limits';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Field } from '../../../shared/ui/field';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { RefreshIcon } from '../../../shared/ui/icons';
import { samplerPresetFormSchema } from '../forms/sampler-preset-form';
import { defaultSamplerPresetFormValues, toSamplerPresetFormValues } from '../forms/sampler-preset-form-values';
import { useCreateSamplerPreset, useUpdateSamplerPreset } from '../mutations/use-sampler-preset-mutations';
import { CONTEXT_TRIM_FIELD } from '../view-models/context-trim-field';
import { describeFormReplyBudget } from '../view-models/preset-form-reply-budget';
import {
  type PresetNumberField,
  REPLY_LIMIT_NUMBER_FIELD,
  SAMPLER_NUMBER_FIELDS,
  type SamplerNumberKey,
} from '../view-models/preset-number-fields';
import { stepPresetNumber } from '../view-models/step-preset-number';
import { PresetNumberInput } from './preset-number-input';
import { ReplyLimitField } from './reply-limit-field';

const NAME_MAX_LENGTH = maxLengthOf(SamplerPresetInputSchema.shape.name) ?? undefined;

export interface SamplerPresetEditorProps {
  actions?: ReactNode;
  onCancelCreate: () => void;
  onCreated: (preset: SamplerPresetSummary) => void;
  preset: SamplerPresetSummary | null;
}

export function SamplerPresetEditor({ actions, onCancelCreate, onCreated, preset }: SamplerPresetEditorProps) {
  const values = useMemo(
    () => (preset ? toSamplerPresetFormValues(preset) : defaultSamplerPresetFormValues('')),
    [preset],
  );
  const { discard, form, isDirty, rebase } = useEntityForm({ schema: samplerPresetFormSchema, values });
  const createMutation = useCreateSamplerPreset({ onSuccess: (response) => onCreated(response.preset) });
  const updateMutation = useUpdateSamplerPreset({
    onSuccess: (response) => rebase(toSamplerPresetFormValues(response.preset)),
  });
  const isCreating = preset === null;
  const isSaving = createMutation.isPending || updateMutation.isPending;
  const { errors } = form.formState;
  const replyLimit = form.watch('maxTokens');
  const budgetHint = describeFormReplyBudget({
    maxContextLength: form.watch('maxContextLength'),
    maxTokens: replyLimit,
  });
  const saveError = createMutation.error ?? updateMutation.error;
  const nameField = form.register('name');
  const trimField = form.register('contextTrimStrategy');

  const step = (name: SamplerNumberKey | 'maxTokens.limit', field: PresetNumberField, direction: 1 | -1) => {
    const next = stepPresetNumber(field, form.getValues(name), direction);
    form.setValue(name, next, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
  };

  const onSubmit = form.handleSubmit((command) => {
    if (preset) {
      updateMutation.mutate({ command, presetId: preset.id });
    } else {
      createMutation.mutate(command);
    }
  });

  let submitLabel = isCreating ? 'Создать preset' : 'Сохранить preset';
  if (isSaving) {
    submitLabel = 'Сохраняем…';
  }

  return (
    <form className="col gap-12" noValidate onSubmit={onSubmit}>
      <div className="sampler-card__naming">
        <Field error={errors.name?.message} id="sampler-name" label="Название">
          <input
            name={nameField.name}
            onBlur={nameField.onBlur}
            onChange={nameField.onChange}
            ref={nameField.ref}
            aria-describedby={errors.name ? fieldErrorId('sampler-name') : undefined}
            aria-invalid={errors.name ? true : undefined}
            autoComplete="off"
            className="input"
            id="sampler-name"
            maxLength={NAME_MAX_LENGTH}
            placeholder="Например: Roleplay long"
          />
        </Field>
        <Field error={errors.contextTrimStrategy?.message} id="sampler-trim" label={CONTEXT_TRIM_FIELD.label}>
          <select
            name={trimField.name}
            onBlur={trimField.onBlur}
            onChange={trimField.onChange}
            ref={trimField.ref}
            autoComplete="off"
            className="input"
            id="sampler-trim"
            title={CONTEXT_TRIM_FIELD.hint}
          >
            {CONTEXT_TRIM_FIELD.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="sampler-card__numbers">
        {SAMPLER_NUMBER_FIELDS.map((field) => {
          const id = `sampler-${field.key}`;
          const error = errors[field.key]?.message;
          return (
            <Field error={error} id={id} key={field.key} label={field.label}>
              <PresetNumberInput
                field={field}
                id={id}
                invalid={error !== undefined}
                onStep={(direction) => step(field.key, field, direction)}
                registration={form.register(field.key)}
              />
            </Field>
          );
        })}
      </div>
      <ReplyLimitField
        budgetHint={budgetHint}
        error={replyLimit.unlimited ? undefined : errors.maxTokens?.limit?.message}
        field={REPLY_LIMIT_NUMBER_FIELD}
        id="sampler-max-length"
        isUnlimited={replyLimit.unlimited}
        limitRegistration={form.register('maxTokens.limit')}
        onStep={(direction) => step('maxTokens.limit', REPLY_LIMIT_NUMBER_FIELD, direction)}
        unlimitedRegistration={form.register('maxTokens.unlimited', { deps: ['maxTokens.limit'] })}
      />
      {saveError ? <ErrorBanner>{getApiErrorMessage(saveError, 'Не удалось сохранить preset.')}</ErrorBanner> : null}
      <div className="row gap-8 sampler-card__footer" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="row gap-8">{actions}</div>
        <div className="row gap-8">
          <button
            className="btn btn--xs"
            disabled={isSaving}
            onClick={() =>
              form.reset(defaultSamplerPresetFormValues(form.getValues('name')), {
                keepDefaultValues: true,
                keepDirtyValues: false,
              })
            }
            title="Вернуть параметры к значениям по умолчанию; название остаётся"
            type="button"
          >
            <RefreshIcon size={11} /> К умолчаниям
          </button>
          <button
            className="btn btn--xs"
            disabled={(!isCreating && !isDirty) || isSaving}
            onClick={isCreating ? onCancelCreate : discard}
            type="button"
          >
            {isCreating ? 'Отменить создание' : 'Отменить'}
          </button>
          <button className="btn btn--primary btn--xs" disabled={(!isCreating && !isDirty) || isSaving} type="submit">
            {submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
