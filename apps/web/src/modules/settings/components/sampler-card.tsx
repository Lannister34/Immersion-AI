import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { CheckIcon, PlusIcon } from '../../../shared/ui/icons';
import { useDeleteSamplerPreset, useSetActiveSamplerPreset } from '../mutations/use-sampler-preset-mutations';
import { chosenSamplerPreset } from '../view-models/chosen-sampler-preset';
import { SamplerPresetEditor } from './sampler-preset-editor';

const ACTION_FAILED_MESSAGE = 'Не удалось применить операцию.';

export interface SamplerCardProps {
  data: SettingsOverviewResponse;
}

export function SamplerCard({ data }: SamplerCardProps) {
  const { sampler } = data;
  const [selectedId, setSelectedId] = useState<string | null>(sampler.activePresetId);
  const [isCreating, setIsCreating] = useState(false);

  const selectedPreset = isCreating ? null : chosenSamplerPreset(sampler, selectedId);

  const deleteMutation = useDeleteSamplerPreset({
    onSuccess: () => setSelectedId(null),
  });
  const setActiveMutation = useSetActiveSamplerPreset();
  const onlyOnePreset = sampler.presets.length <= 1;

  const select = (presetId: string | null, creating: boolean) => {
    setIsCreating(creating);
    setSelectedId(presetId);
    if (!deleteMutation.isPending) deleteMutation.reset();
  };

  const isDeleteOfShownPreset = selectedPreset !== null && deleteMutation.variables === selectedPreset.id;
  const actionError = isDeleteOfShownPreset
    ? setActiveMutation.error
    : (deleteMutation.error ?? setActiveMutation.error);
  const actionErrorMessage = actionError ? getApiErrorMessage(actionError, ACTION_FAILED_MESSAGE) : null;

  let setActiveLabel = 'Сделать активным';
  if (selectedPreset && selectedPreset.id === sampler.activePresetId) {
    setActiveLabel = 'активный';
  } else if (setActiveMutation.isPending) {
    setActiveLabel = '…';
  }

  const presetActions = selectedPreset ? (
    <>
      <button
        className="btn btn--ghost-bordered btn--xs"
        disabled={selectedPreset.id === sampler.activePresetId || setActiveMutation.isPending}
        onClick={() => setActiveMutation.mutate(selectedPreset.id)}
        type="button"
      >
        {setActiveLabel}
      </button>
      <ConfirmDeleteControl
        confirmLabel="Подтвердить удаление"
        disabled={onlyOnePreset || deleteMutation.isPending}
        error={isDeleteOfShownPreset ? deleteMutation.error : null}
        errorFallback={ACTION_FAILED_MESSAGE}
        isPending={isDeleteOfShownPreset && deleteMutation.isPending}
        onCancel={deleteMutation.reset}
        onConfirm={() => deleteMutation.mutate(selectedPreset.id)}
        triggerLabel="Удалить preset"
        triggerTitle={onlyOnePreset ? 'Нельзя удалить последний preset' : 'Удалить preset'}
        variant="row"
      />
    </>
  ) : null;

  return (
    <section className="card settings-card" id="sampler">
      <div className="between settings-card__head">
        <h2 className="heading heading--card">Sampler Presets</h2>
        <button
          className="btn btn--ghost-bordered btn--xs"
          disabled={isCreating}
          onClick={() => select(null, true)}
          type="button"
        >
          <PlusIcon size={11} /> Новый preset
        </button>
      </div>
      <div className="row gap-8 row--wrapping">
        {sampler.presets.map((preset) => {
          const isActive = preset.id === sampler.activePresetId;
          const isSelected = selectedPreset?.id === preset.id;
          const activeClass = isActive ? ' pill--accent' : '';
          const selectedClass = isSelected ? ' sampler-card__preset--selected' : '';
          return (
            <button
              className={`pill sampler-card__preset${activeClass}${selectedClass}`}
              key={preset.id}
              onClick={() => select(preset.id, false)}
              type="button"
            >
              {isActive ? <CheckIcon size={10} /> : null}
              {preset.name}
            </button>
          );
        })}
        {isCreating ? <span className="pill pill--accent sampler-card__preset--draft">новый preset</span> : null}
      </div>
      {actionErrorMessage ? <ErrorBanner>{actionErrorMessage}</ErrorBanner> : null}
      {isCreating || selectedPreset ? (
        <SamplerPresetEditor
          actions={presetActions}
          key={selectedPreset ? `preset:${selectedPreset.id}` : 'create'}
          onCancelCreate={() => select(null, false)}
          onCreated={(preset) => select(preset.id, false)}
          preset={selectedPreset}
        />
      ) : (
        <div className="muted">Пресетов пока нет.</div>
      )}
      <div className="note">
        Привязок к моделям: <span className="mono tnum">{sampler.modelBindingCount}</span>
      </div>
    </section>
  );
}
