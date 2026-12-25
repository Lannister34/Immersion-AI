import type { RuntimeOverviewResponse, RuntimeStartCommand } from '@immersion/contracts/runtime';

import { pluralRu } from '../../../shared/lib/plural';
import { CpuIcon, PlayIcon, SearchIcon } from '../../../shared/ui/icons';
import { formatBytes } from '../lib/format-bytes';
import { toModelRowState } from '../view-models/model-row-state';
import { RUNTIME_STATUS_VIEW } from '../view-models/runtime-status';

interface ModelTableProps {
  isStarting: boolean;
  onSearchChange: (search: string) => void;
  onStart: (command: RuntimeStartCommand) => void;
  overview: RuntimeOverviewResponse;
  search: string;
}

function formatModelsDirsLabel(modelsDirs: string[]): string {
  const [firstDir] = modelsDirs;
  if (firstDir === undefined) return 'каталоги не заданы';
  if (modelsDirs.length === 1) return firstDir;
  return pluralRu(modelsDirs.length, ['каталог', 'каталога', 'каталогов']);
}

export function ModelTable({ isStarting, onSearchChange, onStart, overview, search }: ModelTableProps) {
  const { models, serverConfig, serverStatus } = overview;
  const activeModelView = RUNTIME_STATUS_VIEW[serverStatus.status];
  const filteredModels = models.filter((model) => {
    if (!search.trim()) return true;
    return model.name.toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="between runtime-models__head">
        <div className="row gap-8">
          <h2 style={{ margin: 0, fontSize: 'var(--fz-md)', fontWeight: 600 }}>Модели</h2>
          <span
            className="muted mono"
            style={{ fontSize: 'var(--fz-xs)' }}
            title={serverConfig.modelsDirs.length > 1 ? serverConfig.modelsDirs.join('\n') : undefined}
          >
            {filteredModels.length} найдено · {formatModelsDirsLabel(serverConfig.modelsDirs)}
          </span>
        </div>
        <div className="row gap-8">
          <div className="search search--narrow">
            <SearchIcon size={13} />
            <input
              autoComplete="off"
              onChange={(event) => onSearchChange(event.currentTarget.value)}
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
              const { canStart, isActive } = toModelRowState(model, serverStatus);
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
                  <td className="muted tbl__secondary runtime-models__source" style={{ fontSize: 'var(--fz-xs)' }}>
                    {model.sourceDirectory}
                  </td>
                  <td
                    className={
                      isActive ? 'runtime-models__status' : 'runtime-models__status runtime-models__status--idle'
                    }
                  >
                    {isActive ? (
                      <span className={activeModelView.pillClass}>
                        <span className={activeModelView.dotClass} /> {activeModelView.activeModelLabel}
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
                        disabled={isStarting}
                        onClick={() =>
                          onStart({
                            flashAttention: serverConfig.flashAttention,
                            gpuLayers: serverConfig.gpuLayers,
                            modelPath: model.path,
                            port: serverConfig.port,
                            threads: serverConfig.threads,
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
  );
}
