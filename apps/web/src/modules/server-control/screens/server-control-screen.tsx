import { type ProviderMode, ProviderModeSchema } from '@immersion/contracts/providers';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { pollingInterval } from '../../../shared/api/poll-backoff';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { Topbar } from '../../../shared/ui/topbar';
import { describeVisionSupport, generationReadinessQueryOptions } from '../../generation';
import { ExternalProviderForm } from '../components/external-provider-form';
import { LaunchParamsCard } from '../components/launch-params-card';
import { ModelDirsCard } from '../components/model-dirs-card';
import { ModelTable } from '../components/model-table';
import { RuntimeStatusCard } from '../components/runtime-status-card';
import { ServerLogsCard } from '../components/server-logs-card';
import { useProviderSettingsControls } from '../mutations/use-provider-settings-controls';
import { useRuntimeControls } from '../mutations/use-runtime-controls';
import { providerSettingsQueryOptions } from '../queries/provider-settings-query';
import { runtimeOverviewQueryOptions } from '../queries/runtime-overview-query';
import { RUNTIME_LOAD_FAILED_LABEL, RUNTIME_LOADING_LABEL, RUNTIME_STATUS_VIEW } from '../view-models/runtime-status';

const PROVIDER_MODE_LABELS: Record<ProviderMode, string> = {
  builtin: 'Встроенный',
  external: 'Внешний API',
};

const pollRuntimeOverview = pollingInterval(2_500);

export function ServerControlScreen() {
  const [search, setSearch] = useState('');
  const [paramsOpen, setParamsOpen] = useState(false);
  const providerSettingsQuery = useQuery(providerSettingsQueryOptions());
  const runtimeOverviewQuery = useQuery({
    ...runtimeOverviewQueryOptions(),
    refetchInterval: pollRuntimeOverview,
  });
  const generationReadinessQuery = useQuery(generationReadinessQueryOptions());

  const snapshot = providerSettingsQuery.data;
  const overview = runtimeOverviewQuery.data;
  const status = overview?.serverStatus.status ?? 'idle';
  const activeMode = snapshot?.mode;

  const providerControls = useProviderSettingsControls(activeMode);
  const runtimeControls = useRuntimeControls();

  let runtimeSubtitle = 'Загружаем настройки…';
  if (snapshot) {
    runtimeSubtitle =
      activeMode === 'builtin' ? `Локальный KoboldCpp · ${RUNTIME_STATUS_VIEW[status].label}` : 'Внешний API провайдер';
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
        <h2>{runtimeOverviewQuery.isError ? RUNTIME_LOAD_FAILED_LABEL : RUNTIME_LOADING_LABEL}</h2>
        <p>
          {runtimeOverviewQuery.isError
            ? 'Проверьте rewrite API и состояние встроенного сервера.'
            : 'Получаем список моделей и состояние сервера.'}
        </p>
      </div>
    );
  } else {
    runtimeFallback = (
      <ExternalProviderForm isSaving={providerControls.isSaving} onSave={providerControls.save} snapshot={snapshot} />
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
              {ProviderModeSchema.options.map((mode) => (
                <button
                  className="btn btn--xs"
                  disabled={!snapshot || providerControls.isSaving}
                  key={mode}
                  onClick={() => void providerControls.changeMode(mode)}
                  style={{ background: activeMode === mode ? 'var(--surface-2)' : 'transparent' }}
                  type="button"
                >
                  {PROVIDER_MODE_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>
          {providerControls.modeChangeError ? <ErrorBanner>{providerControls.modeChangeError}</ErrorBanner> : null}
        </div>
        <div className="page__body runtime-page__body">
          {runtimeControls.errorMessage ? <ErrorBanner>{runtimeControls.errorMessage}</ErrorBanner> : null}
          {activeMode === 'builtin' && overview ? (
            <>
              <RuntimeStatusCard
                areParamsOpen={paramsOpen}
                isStopping={runtimeControls.isStopping}
                onStop={runtimeControls.stop}
                onToggleParams={() => setParamsOpen((current) => !current)}
                overview={overview}
                vision={describeVisionSupport(generationReadinessQuery.data?.visionSupport)}
              />

              {paramsOpen ? (
                <>
                  <LaunchParamsCard overview={overview} />
                  <ModelDirsCard dirsStatus={overview.modelsDirsStatus} serverConfig={overview.serverConfig} />
                </>
              ) : null}

              <ModelTable
                isStarting={runtimeControls.isStarting}
                onSearchChange={setSearch}
                onStart={runtimeControls.start}
                overview={overview}
                search={search}
              />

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
