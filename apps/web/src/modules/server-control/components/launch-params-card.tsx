import type { RuntimeConfigCommand, RuntimeLaunchConfig, RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useMemo } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useServerSeededForm } from '../../../shared/hooks/use-server-seeded-form';
import { PlayIcon } from '../../../shared/ui/icons';
import { saveRuntimeConfig } from '../api/save-runtime-config';
import {
  type LaunchParamsFormState,
  launchParamsFormsEqual,
  parseLaunchParamsForm,
  toLaunchParamsForm,
} from '../forms/launch-params-form-state';
import { useStartRuntime } from '../mutations/use-start-runtime';
import { runtimeOverviewQueryKey } from '../queries/runtime-overview-query';
import { type LaunchFlags, sameLaunchFlags } from '../view-models/launch-flags';
import { type LaunchRestartState, toLaunchRestartState } from '../view-models/launch-restart-state';

interface LaunchParamsCardProps {
  overview: RuntimeOverviewResponse;
}

interface LaunchFieldProps {
  children: ReactNode;
  hint: string;
  htmlFor: string;
  label: string;
}

function LaunchField({ children, hint, htmlFor, label }: LaunchFieldProps) {
  return (
    <div className="field">
      <label className="muted" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      <span className="note note--small">{hint}</span>
    </div>
  );
}

function describeRunningConfig(config: RuntimeLaunchConfig | null): string {
  if (!config) {
    return 'Модель запущена с неизвестными параметрами';
  }

  return `Модель работает с ctx ${config.contextSize.toLocaleString('ru-RU')}, GPU ${config.gpuLayers}`;
}

function toLaunchFlags(overview: RuntimeOverviewResponse): LaunchFlags {
  const { flashAttention, gpuLayers, threads } = overview.serverConfig;

  return { flashAttention, gpuLayers, threads };
}

export function LaunchParamsCard({ overview }: LaunchParamsCardProps) {
  const queryClient = useQueryClient();
  const saved = useMemo(() => toLaunchFlags(overview), [overview]);
  const savedForm = useMemo(() => toLaunchParamsForm(saved), [saved]);
  const [form, setForm] = useServerSeededForm(savedForm, launchParamsFormsEqual);

  const saveMutation = useMutation({
    mutationFn: (command: RuntimeConfigCommand) => saveRuntimeConfig(command),
    onSuccess: (next: RuntimeOverviewResponse) => {
      queryClient.setQueryData(runtimeOverviewQueryKey, next);
    },
  });
  const restart = useStartRuntime();

  const parsed = parseLaunchParamsForm(form);
  const validationError = 'error' in parsed ? parsed.error : null;
  const isDirty = 'config' in parsed ? !sameLaunchFlags(parsed.config, saved) : true;
  const restartState: LaunchRestartState = toLaunchRestartState(overview);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!('config' in parsed) || !isDirty || saveMutation.isPending) return;
    saveMutation.mutate(parsed.config);
  };

  const updateField = (patch: Partial<LaunchParamsFormState>) => {
    saveMutation.reset();
    setForm((current) => ({ ...current, ...patch }));
  };

  const errorMessage =
    (saveMutation.error ? getApiErrorMessage(saveMutation.error, 'Не удалось сохранить параметры запуска.') : null) ??
    (restart.error ? getApiErrorMessage(restart.error, 'Не удалось перезапустить модель.') : null);

  return (
    <section aria-label="Параметры запуска" className="card settings-card settings-card--dense">
      <div className="between">
        <h2 className="heading">Параметры запуска</h2>
        <span className="note">Применяются при запуске модели. Контекст берётся из предустановки модели.</span>
      </div>
      <form className="col gap-12" onSubmit={handleSubmit}>
        <div className="launch-params__numbers">
          <LaunchField hint="Слоёв модели на видеокарте (-ngl)." htmlFor="launch-gpu-layers" label="GPU-слои">
            <input
              autoComplete="off"
              className="input mono"
              id="launch-gpu-layers"
              inputMode="numeric"
              onChange={(event) => updateField({ gpuLayers: event.currentTarget.value })}
              value={form.gpuLayers}
            />
          </LaunchField>
          <LaunchField hint="0 — выбрать автоматически." htmlFor="launch-threads" label="Потоки CPU">
            <input
              autoComplete="off"
              className="input mono"
              id="launch-threads"
              inputMode="numeric"
              onChange={(event) => updateField({ threads: event.currentTarget.value })}
              value={form.threads}
            />
          </LaunchField>
        </div>
        <label className="row gap-8 launch-params__flag">
          <input
            checked={form.flashAttention}
            onChange={(event) => updateField({ flashAttention: event.currentTarget.checked })}
            type="checkbox"
          />
          Flash attention
        </label>
        {validationError ? <span className="error-line">{validationError}</span> : null}
        <div className="row gap-8">
          <button
            className="btn btn--ghost-bordered"
            disabled={!isDirty || validationError !== null || saveMutation.isPending}
            type="submit"
          >
            {saveMutation.isPending ? 'Сохраняем…' : 'Сохранить'}
          </button>
          {isDirty && validationError === null ? (
            <button className="btn btn--xs" onClick={() => updateField(savedForm)} type="button">
              Отменить
            </button>
          ) : null}
        </div>
      </form>
      {restartState.kind === 'none' ? null : (
        <div className="card row gap-8 launch-params__restart">
          <span className="launch-params__restart-text">
            {describeRunningConfig(restartState.runningConfig)}.{' '}
            {restartState.kind === 'restart'
              ? 'Перезапустите её, чтобы применить сохранённые параметры.'
              : 'Остановите её и запустите заново, чтобы применить сохранённые параметры.'}
          </span>
          {restartState.kind === 'restart' ? (
            <button
              className="btn btn--xs btn--ghost-bordered"
              disabled={restart.isAnyStartPending}
              onClick={() => restart.start(restartState.command)}
              type="button"
            >
              <PlayIcon size={11} /> {restart.isPending ? 'Перезапускаем…' : 'Перезапустить'}
            </button>
          ) : null}
        </div>
      )}
      {errorMessage ? <div className="card launch-params__error">{errorMessage}</div> : null}
    </section>
  );
}
