import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { CheckIcon, PlusIcon, TrashIcon, XIcon } from '../../../shared/ui/icons';
import { useDeleteSamplerPreset, useSetActiveSamplerPreset } from '../mutations/use-sampler-preset-mutations';
import { SamplerPresetEditor } from './sampler-preset-editor';

export interface SamplerCardProps {
  data: SettingsOverviewResponse;
}

export function SamplerCard({ data }: SamplerCardProps) {
  const { sampler } = data;
  const [selectedId, setSelectedId] = useState<string | null>(sampler.activePresetId);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selectedPreset = isCreating
    ? null
    : (sampler.presets.find((preset) => preset.id === selectedId) ??
      sampler.presets.find((preset) => preset.id === sampler.activePresetId) ??
      sampler.presets[0] ??
      null);

  const deleteMutation = useDeleteSamplerPreset({
    onSuccess: () => {
      setSelectedId(null);
      setConfirmDelete(false);
    },
  });
  const setActiveMutation = useSetActiveSamplerPreset();
  const onlyOnePreset = sampler.presets.length <= 1;

  const select = (presetId: string | null, creating: boolean) => {
    setIsCreating(creating);
    setSelectedId(presetId);
    setConfirmDelete(false);
  };

  const actionError = deleteMutation.error ?? setActiveMutation.error;
  const actionErrorMessage = actionError ? getApiErrorMessage(actionError, 'Не удалось применить операцию.') : null;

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
      {confirmDelete ? (
        <>
          <button
            className="btn btn--danger btn--xs"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate(selectedPreset.id)}
            type="button"
          >
            {deleteMutation.isPending ? '…' : 'Подтвердить удаление'}
          </button>
          <button
            aria-label="Не удалять"
            className="btn btn--icon btn--xs"
            disabled={deleteMutation.isPending}
            onClick={() => setConfirmDelete(false)}
            type="button"
          >
            <XIcon size={11} />
          </button>
        </>
      ) : (
        <button
          aria-label="Удалить preset"
          className="btn btn--icon btn--xs"
          disabled={onlyOnePreset || deleteMutation.isPending}
          onClick={() => setConfirmDelete(true)}
          title={onlyOnePreset ? 'Нельзя удалить последний preset' : 'Удалить preset'}
          type="button"
        >
          <TrashIcon size={11} />
        </button>
      )}
    </>
  ) : null;

  return (
    <section className="card" id="sampler" style={{ padding: 18, display: 'grid', gap: 14 }}>
      <div className="between settings-card__head">
        <h2 style={{ margin: 0, fontSize: 'var(--fz-xl)', fontWeight: 600 }}>Sampler Presets</h2>
        <button
          className="btn btn--ghost-bordered btn--xs"
          disabled={isCreating}
          onClick={() => select(null, true)}
          type="button"
        >
          <PlusIcon size={11} /> Новый preset
        </button>
      </div>
      <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
        {sampler.presets.map((preset) => {
          const isActive = preset.id === sampler.activePresetId;
          const isSelected = selectedPreset?.id === preset.id;
          const className = `pill${isActive ? ' pill--accent' : ''}${isSelected ? ' pill--selected' : ''}`;
          return (
            <button
              className={className}
              key={preset.id}
              onClick={() => select(preset.id, false)}
              style={{ cursor: 'pointer', outline: isSelected ? '1px solid var(--accent)' : 'none' }}
              type="button"
            >
              {isActive ? <CheckIcon size={10} /> : null}
              {preset.name}
            </button>
          );
        })}
        {isCreating ? (
          <span className="pill pill--accent" style={{ outline: '1px dashed var(--accent)' }}>
            новый preset
          </span>
        ) : null}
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
      <div className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
        Привязок к моделям: <span className="mono tnum">{sampler.modelBindingCount}</span>
      </div>
    </section>
  );
}
