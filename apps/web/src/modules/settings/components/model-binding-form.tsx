import type { SettingsSamplerOverview } from '@immersion/contracts/settings';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useEntityForm } from '../../../shared/forms/use-entity-form';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { FieldError } from '../../../shared/ui/field-error';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { modelBindingFormSchema } from '../forms/model-binding-form';
import { emptyModelBindingFormValues } from '../forms/model-binding-form-values';
import { useUpsertModelBinding } from '../mutations/use-model-binding-mutations';
import { chosenSamplerPreset } from '../view-models/chosen-sampler-preset';

const NOTHING_CHOSEN = emptyModelBindingFormValues('');

export interface ModelBindingFormProps {
  sampler: SettingsSamplerOverview;
}

export function ModelBindingForm({ sampler }: ModelBindingFormProps) {
  const { form, rebase, submit } = useEntityForm({ schema: modelBindingFormSchema, values: NOTHING_CHOSEN });
  const addMutation = useUpsertModelBinding({
    onSuccess: () => rebase(emptyModelBindingFormValues(form.getValues('presetId'))),
  });
  const modelError = form.formState.errors.modelName?.message;
  const modelField = form.register('modelName');
  const preset = chosenSamplerPreset(sampler, form.watch('presetId'));

  const onSubmit = submit(({ modelName }) => {
    if (preset) addMutation.mutate({ modelName, presetId: preset.id });
  });

  return (
    <>
      <form noValidate onSubmit={onSubmit}>
        <div className="row gap-8 binding-form">
          <div className="field binding-form__model">
            <label htmlFor="binding-model-name">Имя файла модели</label>
            <input
              aria-describedby={modelError ? fieldErrorId('binding-model-name') : undefined}
              aria-invalid={modelError ? true : undefined}
              autoComplete="off"
              className="input mono"
              id="binding-model-name"
              name={modelField.name}
              onChange={modelField.onChange}
              placeholder="Например: Qwen3.5-35B-A3B-heretic-Q5_K_M.gguf"
              ref={modelField.ref}
            />
          </div>
          <div className="field binding-form__preset">
            <label htmlFor="binding-preset-id">Preset</label>
            <select
              autoComplete="off"
              className="input"
              id="binding-preset-id"
              onChange={(event) => form.setValue('presetId', event.currentTarget.value)}
              value={preset?.id ?? ''}
            >
              {sampler.presets.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <button
            className="btn btn--primary btn--xs"
            disabled={preset === null || addMutation.isPending}
            type="submit"
          >
            {addMutation.isPending ? '…' : 'Привязать'}
          </button>
        </div>
        {modelError ? <FieldError fieldId="binding-model-name">{modelError}</FieldError> : null}
      </form>
      {addMutation.error ? (
        <ErrorBanner>{getApiErrorMessage(addMutation.error, 'Не удалось обновить привязку.')}</ErrorBanner>
      ) : null}
    </>
  );
}
