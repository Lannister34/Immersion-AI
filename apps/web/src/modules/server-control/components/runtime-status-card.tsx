import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';

import { PowerIcon, SlidersIcon } from '../../../shared/ui/icons';
import type { VisionSupportViewModel } from '../../generation';
import { toRuntimeLaunchFacts } from '../view-models/runtime-launch-facts';
import { RUNTIME_STATUS_VIEW, RUNTIME_WITHOUT_MODEL_LABEL } from '../view-models/runtime-status';
import { canStopRuntime } from '../view-models/runtime-stop-availability';

interface RuntimeStatusCardProps {
  areParamsOpen: boolean;
  isStopping: boolean;
  onStop: () => void;
  onToggleParams: () => void;
  overview: RuntimeOverviewResponse;
  vision: VisionSupportViewModel;
}

export function RuntimeStatusCard({
  areParamsOpen,
  isStopping,
  onStop,
  onToggleParams,
  overview,
  vision,
}: RuntimeStatusCardProps) {
  const { error, model, pid, status } = overview.serverStatus;
  const { dotClass, label, pillClass } = RUNTIME_STATUS_VIEW[status];
  const { contextSize, gpuLayers, port } = toRuntimeLaunchFacts(overview);

  return (
    <section className="card runtime-status">
      <span className={dotClass} style={{ width: 14, height: 14 }} />
      <div className="col gap-4">
        <div className="row gap-12 runtime-status__title">
          <strong style={{ fontSize: 'var(--fz-xl)' }}>{model ?? RUNTIME_WITHOUT_MODEL_LABEL}</strong>
          <span className={pillClass}>{label}</span>
          {status === 'running' ? (
            <span className={vision.tone === 'ok' ? 'pill pill--ok' : 'pill'} title={vision.hint}>
              {vision.label}
            </span>
          ) : null}
        </div>
        {status === 'error' && error ? (
          <div className="row">
            <span className="pill pill--danger runtime-status__error">{error}</span>
          </div>
        ) : null}
        <div className="row gap-16 muted mono runtime-status__facts">
          <span>port {port}</span>
          {pid ? <span>pid {pid}</span> : null}
          <span>ctx {contextSize?.toLocaleString('ru-RU') ?? '—'}</span>
          <span>GPU {gpuLayers ?? '—'}</span>
        </div>
      </div>
      <div className="row gap-8 runtime-status__actions">
        <button
          className="btn btn--ghost-bordered"
          onClick={onToggleParams}
          style={areParamsOpen ? { background: 'var(--surface-2)' } : undefined}
          type="button"
        >
          <SlidersIcon size={13} /> Параметры
        </button>
        {canStopRuntime(status) ? (
          <button className="btn btn--danger" disabled={isStopping} onClick={onStop} type="button">
            <PowerIcon size={13} /> Остановить
          </button>
        ) : null}
      </div>
    </section>
  );
}
