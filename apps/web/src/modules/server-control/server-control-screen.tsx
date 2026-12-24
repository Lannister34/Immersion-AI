import type { PatchProviderSettingsCommand, ProviderMode } from '@immersion/contracts/providers';
import type { RuntimeOverviewResponse, RuntimeStartCommand } from '@immersion/contracts/runtime';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { Topbar } from '../../app/layout/topbar';
import { getApiErrorMessage } from '../../shared/api/get-api-error-message';
import { pollingInterval } from '../../shared/api/poll-backoff';
import { pluralRu } from '../../shared/lib/plural';
import { ErrorBanner } from '../../shared/ui/error-banner';
import { CpuIcon, PlayIcon, PowerIcon, SearchIcon, SlidersIcon } from '../../shared/ui/icons';
import { describeVisionSupport, generationReadinessQueryKey, generationReadinessQueryOptions } from '../generation';
import { saveProviderSettings } from './api/save-provider-settings';
import { startRuntime } from './api/start-runtime';
import { stopRuntime } from './api/stop-runtime';
import { ExternalProviderForm } from './components/external-provider-form';
import { LaunchParamsCard } from './components/launch-params-card';
import { ModelDirsCard } from './model-dirs-card';
import { providerSettingsQueryKey, providerSettingsQueryOptions } from './queries/provider-settings-query';
import { runtimeOverviewQueryKey, runtimeOverviewQueryOptions } from './queries/runtime-overview-query';
import { startRuntimeMutationKey } from './queries/start-runtime-mutation-key';
import { ServerLogsCard } from './server-logs-card';
import { toModelRowState } from './view-models/model-row-state';
import { canStopRuntime } from './view-models/runtime-stop-availability';

function formatModelsDirsLabel(modelsDirs: string[]): string {
  const [firstDir] = modelsDirs;
  if (firstDir === undefined) return 'каталоги не заданы';
  if (modelsDirs.length === 1) return firstDir;
  return pluralRu(modelsDirs.length, ['каталог', 'каталога', 'каталогов']);
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

const RUNTIME_STATUS_LABELS: Record<RuntimeOverviewResponse['serverStatus']['status'], string> = {
  idle: 'остановлен',
  starting: 'запускается',
  running: 'работает',
  stopping: 'останавливается',
  error: 'ошибка',
};

const RUNTIME_STATUS_DOT: Record<RuntimeOverviewResponse['serverStatus']['status'], string> = {
  idle: 'dot dot--idle',
  starting: 'dot dot--pulse',
  running: 'dot dot--running',
  stopping: 'dot dot--pulse',
  error: 'dot dot--danger',
};

const RUNTIME_STATUS_PILL: Record<RuntimeOverviewResponse['serverStatus']['status'], string> = {
  idle: 'pill',
  starting: 'pill pill--warn',
  running: 'pill pill--ok',
  stopping: 'pill pill--warn',
  error: 'pill pill--danger',
};

const ACTIVE_MODEL_STATUS_LABELS: Record<RuntimeOverviewResponse['serverStatus']['status'], string> = {
  idle: 'остановлена',
  starting: 'запускается',
  running: 'активна',
  stopping: 'останавливается',
  error: 'ошибка',
};

const pollRuntimeOverview = pollingInterval(2_500);

export function ServerControlScreen() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [paramsOpen, setParamsOpen] = useState(false);
  const providerSettingsQuery = useQuery(providerSettingsQueryOptions());
  const runtimeOverviewQuery = useQuery({
    ...runtimeOverviewQueryOptions(),
    refetchInterval: pollRuntimeOverview,
  });

  const saveProviderMutation = useMutation({
    mutationFn: (command: PatchProviderSettingsCommand) => saveProviderSettings(command),
    onSuccess: async (snapshot) => {
      await queryClient.cancelQueries({ queryKey: providerSettingsQueryKey });
      queryClient.setQueryData(providerSettingsQueryKey, snapshot);
      void queryClient.invalidateQueries({ queryKey: generationReadinessQueryKey });
    },
  });

  const startRuntimeMutation = useMutation({
    mutationFn: (command: RuntimeStartCommand) => startRuntime(command),
    mutationKey: startRuntimeMutationKey,
    onSuccess: (overview: RuntimeOverviewResponse) => {
      queryClient.setQueryData(runtimeOverviewQueryKey, overview);
    },
  });

  const stopRuntimeMutation = useMutation({
    mutationFn: () => stopRuntime(),
    onSuccess: (overview: RuntimeOverviewResponse) => {
      queryClient.setQueryData(runtimeOverviewQueryKey, overview);
    },
  });

  const isRuntimeStarting = useIsMutating({ mutationKey: startRuntimeMutationKey }) > 0;
  const [modeChangeError, setModeChangeError] = useState<string | null>(null);

  const snapshot = providerSettingsQuery.data;
  const generationReadinessQuery = useQuery(generationReadinessQueryOptions());
  const overview = runtimeOverviewQuery.data;
  const status = overview?.serverStatus.status ?? 'idle';
  const activeMode = snapshot?.mode;

  const handleModeChange = async (mode: ProviderMode) => {
    if (!snapshot || mode === activeMode || saveProviderMutation.isPending) return;
    setModeChangeError(null);
    try {
      await saveProviderMutation.mutateAsync({ mode });
    } catch (error) {
      setModeChangeError(getApiErrorMessage(error, 'Не удалось переключить режим провайдера.'));
    }
  };

  const handleRuntimeStart = (command: RuntimeStartCommand) => {
    startRuntimeMutation.mutate(command);
  };

  const handleRuntimeStop = () => {
    stopRuntimeMutation.mutate();
  };

  let runtimeActionErrorMessage: string | null = null;
  if (startRuntimeMutation.error) {
    runtimeActionErrorMessage = getApiErrorMessage(startRuntimeMutation.error, 'Не удалось запустить модель.');
  } else if (stopRuntimeMutation.error) {
    runtimeActionErrorMessage = getApiErrorMessage(stopRuntimeMutation.error, 'Не удалось остановить сервер.');
  }

  const filteredModels = (overview?.models ?? []).filter((model) => {
    if (!search.trim()) return true;
    return model.name.toLowerCase().includes(search.trim().toLowerCase());
  });
  const activeModelName = overview?.serverStatus.model ?? null;
  const isProcessUp = status === 'running' || status === 'starting';
  const runningLaunch = isProcessUp ? (overview?.serverStatus.launchConfig ?? null) : null;
  const displayedGpuLayers = isProcessUp ? runningLaunch?.gpuLayers : overview?.serverConfig.gpuLayers;
  const vision = describeVisionSupport(generationReadinessQuery.data?.visionSupport);

  let runtimeSubtitle = 'Загружаем настройки…';
  if (snapshot) {
    runtimeSubtitle =
      activeMode === 'builtin' ? `Локальный KoboldCpp · ${RUNTIME_STATUS_LABELS[status]}` : 'Внешний API провайдер';
  } else if (providerSettingsQuery.isError) {
    runtimeSubtitle = 'Режим неизвестен';
  }

  let runtimeFallback: ReactNode;
  if (!snapshot) {
    runtimeFallback = providerSettingsQuery.isError ? (
      <ErrorBanner>
        <div className="between">
          <span>{getApiErrorMessage(providerSettingsQuery.error, 'Не удалось загрузить настройки провайдера.')}</span>
          <button className="btn btn--xs" onClick={() => void providerSettingsQuery.refetch()} type="button">
            Повторить
          </button>
        </div>
      </ErrorBanner>
    ) : (
      <div className="empty" style={{ padding: 60 }}>
        <p>Загрузка настроек провайдера…</p>
      </div>
    );
  } else if (activeMode === 'builtin') {
    runtimeFallback = (
      <div className="empty" style={{ padding: 60 }}>
        <h2>{runtimeOverviewQuery.isError ? 'Не удалось загрузить runtime' : 'Загрузка runtime'}</h2>
        <p>
          {runtimeOverviewQuery.isError
            ? 'Проверьте rewrite API и состояние встроенного сервера.'
            : 'Получаем список моделей и состояние сервера.'}
        </p>
      </div>
    );
  } else {
    runtimeFallback = (
      <ExternalProviderForm
        isSaving={saveProviderMutation.isPending}
        onSave={(command) => saveProviderMutation.mutateAsync(command)}
        snapshot={snapshot}
      />
    );
  }

  return (
    <main className="main">
      <Topbar crumbs={[{ label: 'API / Сервер', strong: true }]} />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">LLM-runtime</h1>
              <div className="page__sub">{runtimeSubtitle}</div>
            </div>
            <div className="row gap-2 card" style={{ padding: 2 }}>
              <button
                className="btn btn--xs"
                disabled={!snapshot || saveProviderMutation.isPending}
                onClick={() => void handleModeChange('builtin')}
                style={{ background: activeMode === 'builtin' ? 'var(--surface-2)' : 'transparent' }}
                type="button"
              >
                Встроенный
              </button>
              <button
                className="btn btn--xs"
                disabled={!snapshot || saveProviderMutation.isPending}
                onClick={() => void handleModeChange('external')}
                style={{ background: activeMode === 'external' ? 'var(--surface-2)' : 'transparent' }}
                type="button"
              >
                Внешний API
              </button>
            </div>
          </div>
          {modeChangeError ? <ErrorBanner>{modeChangeError}</ErrorBanner> : null}
        </div>
        <div className="page__body runtime-page__body">
          {runtimeActionErrorMessage ? <ErrorBanner>{runtimeActionErrorMessage}</ErrorBanner> : null}
          {activeMode === 'builtin' && overview ? (
            <>
              <section className="card runtime-status">
                <span className={RUNTIME_STATUS_DOT[status]} style={{ width: 14, height: 14 }} />
                <div className="col gap-4">
                  <div className="row gap-12 runtime-status__title">
                    <strong style={{ fontSize: 'var(--fz-xl)' }}>{activeModelName ?? 'Модель не выбрана'}</strong>
                    <span className={RUNTIME_STATUS_PILL[status]}>{RUNTIME_STATUS_LABELS[status]}</span>
                    {status === 'running' ? (
                      <span className={vision.tone === 'ok' ? 'pill pill--ok' : 'pill'} title={vision.hint}>
                        {vision.label}
                      </span>
                    ) : null}
                  </div>
                  {status === 'error' && overview.serverStatus.error ? (
                    <div className="row">
                      <span className="pill pill--danger runtime-status__error">{overview.serverStatus.error}</span>
                    </div>
                  ) : null}
                  <div className="row gap-16 muted mono runtime-status__facts">
                    <span>port {overview.serverConfig.port}</span>
                    {overview.serverStatus.pid ? <span>pid {overview.serverStatus.pid}</span> : null}
                    <span>ctx {runningLaunch ? runningLaunch.contextSize.toLocaleString('ru-RU') : '—'}</span>
                    <span>GPU {displayedGpuLayers ?? '—'}</span>
                  </div>
                </div>
                <div className="row gap-8 runtime-status__actions">
                  <button
                    className="btn btn--ghost-bordered"
                    onClick={() => setParamsOpen((current) => !current)}
                    style={paramsOpen ? { background: 'var(--surface-2)' } : undefined}
                    type="button"
                  >
                    <SlidersIcon size={13} /> Параметры
                  </button>
                  {canStopRuntime(status) ? (
                    <button
                      className="btn btn--danger"
                      disabled={stopRuntimeMutation.isPending}
                      onClick={handleRuntimeStop}
                      type="button"
                    >
                      <PowerIcon size={13} /> Остановить
                    </button>
                  ) : null}
                </div>
              </section>

              {paramsOpen ? (
                <>
                  <LaunchParamsCard overview={overview} />
                  <ModelDirsCard dirsStatus={overview.modelsDirsStatus} serverConfig={overview.serverConfig} />
                </>
              ) : null}

              <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="between runtime-models__head">
                  <div className="row gap-8">
                    <h2 style={{ margin: 0, fontSize: 'var(--fz-md)', fontWeight: 600 }}>Модели</h2>
                    <span
                      className="muted mono"
                      style={{ fontSize: 'var(--fz-xs)' }}
                      title={
                        overview.serverConfig.modelsDirs.length > 1
                          ? overview.serverConfig.modelsDirs.join('\n')
                          : undefined
                      }
                    >
                      {filteredModels.length} найдено · {formatModelsDirsLabel(overview.serverConfig.modelsDirs)}
                    </span>
                  </div>
                  <div className="row gap-8">
                    <div className="search search--narrow">
                      <SearchIcon size={13} />
                      <input
                        autoComplete="off"
                        onChange={(event) => setSearch(event.currentTarget.value)}
                        placeholder="Имя модели"
                        value={search}
                      />
                    </div>
                  </div>
                </div>
                <table className="tbl runtime-models__table">
                  <thead>
                    <tr>
                      <th>Модель</th>
                      <th className="tbl__secondary">Размер</th>
                      <th className="tbl__secondary">Источник</th>
                      <th>Статус</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredModels.length === 0 ? (
                      <tr>
                        <td colSpan={5}>
                          <div className="empty" style={{ padding: 20 }}>
                            <p>Модели не найдены. Проверьте каталог моделей в настройках runtime.</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredModels.map((model) => {
                        const { canStart, isActive } = toModelRowState(model, overview.serverStatus);
                        return (
                          <tr
                            className="runtime-models__row"
                            key={model.path}
                            style={isActive ? { background: 'var(--accent-soft)' } : undefined}
                          >
                            <td className="runtime-models__name">
                              <div className="row gap-8 runtime-model">
                                <CpuIcon size={14} stroke={isActive ? 'var(--accent)' : 'var(--muted)'} />
                                <div>
                                  <div className="row gap-6">
                                    <strong style={{ fontWeight: isActive ? 600 : 500 }}>{model.name}</strong>
                                    {model.visionProjectorPath ? (
                                      <span
                                        className="pill pill--ok"
                                        style={{ fontSize: 'var(--fz-2xs)' }}
                                        title="Рядом найден mmproj — модель запустится с поддержкой изображений."
                                      >
                                        Изображения
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="muted mono runtime-model__path">{model.path}</div>
                                </div>
                              </div>
                            </td>
                            <td className="mono tnum tbl__secondary runtime-models__size">{formatBytes(model.size)}</td>
                            <td
                              className="muted tbl__secondary runtime-models__source"
                              style={{ fontSize: 'var(--fz-xs)' }}
                            >
                              {model.sourceDirectory}
                            </td>
                            <td
                              className={
                                isActive
                                  ? 'runtime-models__status'
                                  : 'runtime-models__status runtime-models__status--idle'
                              }
                            >
                              {isActive ? (
                                <span className={RUNTIME_STATUS_PILL[status]}>
                                  <span className={RUNTIME_STATUS_DOT[status]} /> {ACTIVE_MODEL_STATUS_LABELS[status]}
                                </span>
                              ) : (
                                <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
                                  —
                                </span>
                              )}
                            </td>
                            <td className="runtime-models__action" style={{ textAlign: 'right' }}>
                              {canStart ? (
                                <button
                                  className="btn btn--xs btn--ghost-bordered"
                                  disabled={isRuntimeStarting}
                                  onClick={() =>
                                    handleRuntimeStart({
                                      flashAttention: overview.serverConfig.flashAttention,
                                      gpuLayers: overview.serverConfig.gpuLayers,
                                      modelPath: model.path,
                                      port: overview.serverConfig.port,
                                      threads: overview.serverConfig.threads,
                                      ...(model.visionProjectorPath ? { mmprojPath: model.visionProjectorPath } : {}),
                                    })
                                  }
                                  type="button"
                                >
                                  <PlayIcon size={11} /> Запустить
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </section>

              <ServerLogsCard status={status} />
            </>
          ) : (
            runtimeFallback
          )}
        </div>
      </div>
    </main>
  );
}
