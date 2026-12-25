import type { ModelPresetBindingDto, SamplerPresetSummary } from '@immersion/contracts/settings';
import { useId, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { FieldError } from '../../../shared/ui/field-error';
import { fieldErrorId } from '../../../shared/ui/field-error-id';
import { TrashIcon, XIcon } from '../../../shared/ui/icons';
import { useDeleteModelBinding, useUpsertModelBinding } from '../mutations/use-model-binding-mutations';

export interface ModelBindingRowProps {
  binding: ModelPresetBindingDto;
  presets: SamplerPresetSummary[];
}

export function ModelBindingRow({ binding, presets }: ModelBindingRowProps) {
  const { modelName } = binding;
  const presetFieldId = useId();
  const [isConfirming, setIsConfirming] = useState(false);
  const upsertMutation = useUpsertModelBinding();
  const deleteMutation = useDeleteModelBinding();

  const isBusy = upsertMutation.isPending || deleteMutation.isPending;
  const error = upsertMutation.error ?? deleteMutation.error;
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
          aria-describedby={error ? fieldErrorId(presetFieldId) : undefined}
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
        {isConfirming ? (
          <>
            <button className="btn btn--danger btn--xs" disabled={isBusy} onClick={remove} type="button">
              {deleteMutation.isPending ? '…' : 'Удалить'}
            </button>
            <button
              aria-label="Не удалять"
              className="btn btn--icon btn--xs"
              disabled={isBusy}
              onClick={() => setIsConfirming(false)}
              type="button"
            >
              <XIcon size={11} />
            </button>
          </>
        ) : (
          <button
            aria-label="Удалить привязку"
            className="btn btn--icon btn--xs"
            disabled={isBusy}
            onClick={() => setIsConfirming(true)}
            title="Удалить привязку"
            type="button"
          >
            <TrashIcon size={11} />
          </button>
        )}
      </div>
      {error ? (
        <FieldError fieldId={presetFieldId}>{getApiErrorMessage(error, 'Не удалось обновить привязку.')}</FieldError>
      ) : null}
    </div>
  );
}
