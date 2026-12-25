import type { ModelPresetBindingDto, SamplerPresetSummary } from '@immersion/contracts/settings';
import { useId } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { FieldError } from '../../../shared/ui/field-error';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { useDeleteModelBinding, useUpsertModelBinding } from '../mutations/use-model-binding-mutations';

const UPDATE_FAILED_MESSAGE = 'Не удалось обновить привязку.';

export interface ModelBindingRowProps {
  binding: ModelPresetBindingDto;
  presets: SamplerPresetSummary[];
}

export function ModelBindingRow({ binding, presets }: ModelBindingRowProps) {
  const { modelName } = binding;
  const presetFieldId = useId();
  const upsertMutation = useUpsertModelBinding();
  const deleteMutation = useDeleteModelBinding();

  const isBusy = upsertMutation.isPending || deleteMutation.isPending;
  const shownPresetId = upsertMutation.isPending ? upsertMutation.variables.presetId : binding.presetId;

  const changePreset = (presetId: string) => {
    deleteMutation.reset();
    upsertMutation.mutate({ modelName, presetId });
  };

  const remove = () => {
    upsertMutation.reset();
    deleteMutation.mutate(modelName);
  };

  return (
    <div className="binding-row">
      <div className="row gap-8 binding-row__controls">
        <span className="mono truncate binding-row__model" title={modelName}>
          {modelName}
        </span>
        <select
          aria-describedby={upsertMutation.error ? fieldErrorId(presetFieldId) : undefined}
          aria-label={`Preset модели ${modelName}`}
          autoComplete="off"
          className="input binding-row__preset"
          disabled={isBusy}
          id={presetFieldId}
          onChange={(event) => changePreset(event.currentTarget.value)}
          value={shownPresetId}
        >
          {presets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
        </select>
        <ConfirmDeleteControl
          confirmLabel="Удалить"
          disabled={isBusy}
          error={deleteMutation.error}
          errorFallback={UPDATE_FAILED_MESSAGE}
          isPending={deleteMutation.isPending}
          onCancel={deleteMutation.reset}
          onConfirm={remove}
          triggerLabel="Удалить привязку"
          variant="row"
        />
      </div>
      {upsertMutation.error ? (
        <FieldError fieldId={presetFieldId}>
          {getApiErrorMessage(upsertMutation.error, UPDATE_FAILED_MESSAGE)}
        </FieldError>
      ) : null}
    </div>
  );
}
