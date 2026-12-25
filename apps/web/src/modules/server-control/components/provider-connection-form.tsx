import type {
  PatchProviderSettingsCommand,
  ProviderConfigView,
  ProviderDefinition,
  ProviderModelsProbeCommand,
  ProviderSettingsSnapshot,
  ProviderType,
} from '@immersion/contracts/providers';
import { useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useEntityForm } from '../../../shared/forms/use-entity-form';
import { pluralRu } from '../../../shared/lib/plural';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Field } from '../../../shared/ui/field';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { probeProviderModels } from '../api/probe-provider-models';
import { providerFormSchema } from '../forms/provider-form';
import { toProviderFormValues } from '../forms/provider-form-values';
import { toProviderKeyChange } from '../forms/provider-key-change';

const MODELS_ERROR = 'Не удалось получить список моделей.';

export interface ProviderConnectionFormProps {
  config: ProviderConfigView | undefined;
  definition: ProviderDefinition | undefined;
  isActive: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (command: PatchProviderSettingsCommand) => Promise<ProviderSettingsSnapshot>;
  provider: ProviderType;
}

function describeApiKeyPlaceholder(clearRequested: boolean, keySaved: boolean, fieldPlaceholder?: string): string {
  if (clearRequested) return 'ключ будет удалён при сохранении';
  if (keySaved) return 'ключ сохранён — введите новый, чтобы заменить';
  return fieldPlaceholder ?? 'опционально';
}

export function ProviderConnectionForm({
  config,
  definition,
  isActive,
  isSaving,
  onCancel,
  onSave,
  provider,
}: ProviderConnectionFormProps) {
  const values = useMemo(() => toProviderFormValues(config, definition), [config, definition]);
  const { discard, form, isDirty, rebase } = useEntityForm({ schema: providerFormSchema, values });
  const saveMutation = useMutation({
    mutationFn: (command: PatchProviderSettingsCommand) => onSave(command),
    onSuccess: (saved) => rebase(toProviderFormValues(saved.providerConfigs[provider], definition)),
  });
  const modelsMutation = useMutation({
    mutationFn: (command: ProviderModelsProbeCommand) => probeProviderModels(command),
  });

  const { errors } = form.formState;
  const current = form.watch();
  const isBusy = isSaving || saveMutation.isPending;
  const hasChanges = isDirty || !isActive;
  const availableModels = modelsMutation.data?.status === 'ok' ? modelsMutation.data.models : [];
  let modelsError: string | null = null;
  if (modelsMutation.error) {
    modelsError = getApiErrorMessage(modelsMutation.error, MODELS_ERROR);
  } else if (modelsMutation.data?.status === 'error') {
    modelsError = modelsMutation.data.issue?.message ?? MODELS_ERROR;
  }

  const fieldOf = (key: string) => definition?.fields.find((field) => field.key === key);
  const urlField = fieldOf('url');
  const apiKeyField = fieldOf('apiKey');
  const modelField = fieldOf('model');
  const apiKeySaved = config?.apiKeyConfigured === true;
  const savedKeyMayBeDropped =
    apiKeySaved &&
    !current.clearApiKey &&
    current.newApiKey.trim().length === 0 &&
    current.url.trim() !== values.url.trim();
  const urlInput = form.register('url');
  const apiKeyInput = form.register('newApiKey');
  const modelInput = form.register('model');

  const onSubmit = form.handleSubmit((command) => {
    if (modelsError !== null) modelsMutation.reset();
    saveMutation.mutate({ activeProvider: provider, config: command });
  });

  const toggleKeyRemoval = () => {
    form.setValue('clearApiKey', !current.clearApiKey, { shouldDirty: true });
    form.setValue('newApiKey', '', { shouldDirty: true, shouldValidate: true });
  };

  const requestModels = async () => {
    if (!(await form.trigger(['url', 'newApiKey']))) return;
    const draft = form.getValues();
    modelsMutation.mutate({ provider, url: draft.url.trim(), ...toProviderKeyChange(draft) });
  };

  const cancel = () => {
    discard();
    saveMutation.reset();
    onCancel();
  };

  return (
    <form className="col gap-12" noValidate onSubmit={onSubmit}>
      <Field error={errors.url?.message} id="provider-url" label="Base URL">
        <input
          name={urlInput.name}
          onBlur={urlInput.onBlur}
          onChange={urlInput.onChange}
          ref={urlInput.ref}
          aria-describedby={errors.url ? fieldErrorId('provider-url') : undefined}
          aria-invalid={errors.url ? true : undefined}
          autoComplete="off"
          className="input"
          id="provider-url"
          placeholder={urlField?.placeholder ?? urlField?.defaultValue}
          readOnly={isBusy}
          type="url"
        />
        {savedKeyMayBeDropped ? (
          <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
            Если новый адрес ведёт на другой сервер (схема, хост или порт), сохранённый ключ будет удалён при сохранении
            — введите ключ заново.
          </span>
        ) : null}
      </Field>
      {apiKeyField ? (
        <Field error={errors.newApiKey?.message} id="provider-api-key" label="API-ключ">
          <div className="row gap-8">
            <input
              name={apiKeyInput.name}
              onBlur={apiKeyInput.onBlur}
              onChange={apiKeyInput.onChange}
              ref={apiKeyInput.ref}
              aria-describedby={errors.newApiKey ? fieldErrorId('provider-api-key') : undefined}
              aria-invalid={errors.newApiKey ? true : undefined}
              autoComplete="new-password"
              className="input"
              disabled={current.clearApiKey}
              id="provider-api-key"
              placeholder={describeApiKeyPlaceholder(current.clearApiKey, apiKeySaved, apiKeyField.placeholder)}
              readOnly={isBusy}
              style={{ flex: 1 }}
              type="password"
            />
            {apiKeySaved ? (
              <button className="btn btn--ghost-bordered" disabled={isBusy} onClick={toggleKeyRemoval} type="button">
                {current.clearApiKey ? 'Не удалять' : 'Удалить ключ'}
              </button>
            ) : null}
          </div>
        </Field>
      ) : null}
      {modelField ? (
        <Field error={errors.model?.message ?? modelsError ?? undefined} id="provider-model" label="Модель">
          <div className="row gap-8">
            <input
              name={modelInput.name}
              onBlur={modelInput.onBlur}
              onChange={modelInput.onChange}
              ref={modelInput.ref}
              aria-describedby={errors.model || modelsError ? fieldErrorId('provider-model') : undefined}
              aria-invalid={errors.model ? true : undefined}
              autoComplete="off"
              className="input"
              id="provider-model"
              list="provider-models"
              placeholder={modelField.placeholder ?? 'опционально'}
              readOnly={isBusy}
              style={{ flex: 1 }}
            />
            <button
              className="btn btn--ghost-bordered"
              disabled={current.url.trim().length === 0 || modelsMutation.isPending}
              onClick={() => void requestModels()}
              type="button"
            >
              {modelsMutation.isPending ? 'Запрашиваем…' : 'Список моделей'}
            </button>
          </div>
          <datalist id="provider-models">
            {availableModels.map((model) => (
              <option key={model.id} value={model.id} />
            ))}
          </datalist>
          {availableModels.length > 0 ? (
            <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
              Провайдер вернул {pluralRu(availableModels.length, ['модель', 'модели', 'моделей'])} — они подсказываются
              в поле.
            </span>
          ) : null}
        </Field>
      ) : null}
      {saveMutation.error ? (
        <ErrorBanner>
          {getApiErrorMessage(saveMutation.error, 'Не удалось сохранить настройки внешнего API.')}
        </ErrorBanner>
      ) : null}
      <div className="row gap-8" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>
        {saveMutation.isSuccess && !hasChanges ? (
          <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
            Настройки внешнего API сохранены.
          </span>
        ) : null}
        <button className="btn" disabled={!hasChanges || isBusy} onClick={cancel} type="button">
          Отменить
        </button>
        <button className="btn btn--primary" disabled={!hasChanges || isBusy} type="submit">
          {isBusy ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </div>
    </form>
  );
}
