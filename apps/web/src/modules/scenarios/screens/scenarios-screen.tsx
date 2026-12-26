import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useMemo, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { buildTagCloud, filterByTags, toggleTag } from '../../../shared/lib/catalog-tags';
import { findImportFileRefusal } from '../../../shared/lib/import-file-refusal';
import { pluralRu } from '../../../shared/lib/plural';
import { readImportFile } from '../../../shared/lib/read-import-file';
import { FileImportButton } from '../../../shared/ui/file-import-button';
import { FilterChips } from '../../../shared/ui/filter-chips';
import { PlusIcon, SearchIcon } from '../../../shared/ui/icons';
import { ListState } from '../../../shared/ui/list-state';
import { Topbar } from '../../../shared/ui/topbar';
import { importScenario } from '../api/import-scenario';
import { ScenarioRow } from '../components/scenario-row';
import { scenarioListQueryKey, scenarioListQueryOptions } from '../queries/scenario-list-query';
import {
  SCENARIO_ORDER,
  SCENARIO_SEARCH_PLACEHOLDER,
  type ScenarioSortMode,
  searchScenarios,
} from '../view-models/scenario-catalog';

function scenarioCountLabel(count: number): string {
  return `${pluralRu(count, ['сценарий', 'сценария', 'сценариев'])} в библиотеке`;
}

const SCENARIO_SKELETON_CARD_COUNT = 3;

function ScenariosListSkeleton() {
  return (
    <div className="card-stack">
      {Array.from({ length: SCENARIO_SKELETON_CARD_COUNT }, (_, index) => (
        <div className="card scenario-row-skeleton" key={index} />
      ))}
    </div>
  );
}

export function ScenariosScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(scenarioListQueryOptions());
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState<readonly string[]>([]);
  const [sortMode, setSortMode] = useState<ScenarioSortMode>('updated');
  const [importError, setImportError] = useState<string | null>(null);
  const importMutation = useMutation({
    mutationFn: async (file: File) => importScenario(await readImportFile(file)),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: scenarioListQueryKey });
      await navigate({ to: '/scenarios/$scenarioId', params: { scenarioId: response.scenario.id } });
    },
  });

  const handleImportFile = (file: File) => {
    const refusal = findImportFileRefusal(file);
    setImportError(refusal);
    if (refusal !== null) return;
    importMutation.mutate(file, {
      onError: (error) => setImportError(getApiErrorMessage(error, 'Не удалось импортировать сценарий.')),
    });
  };

  const items = query.data?.items ?? [];
  const tagCloud = useMemo(() => buildTagCloud(items), [items]);

  const filtered = useMemo(() => {
    const matched = filterByTags(searchScenarios(items, search), activeTags);
    return [...matched].sort(SCENARIO_ORDER[sortMode]);
  }, [items, search, activeTags, sortMode]);

  let subtitle = scenarioCountLabel(items.length);
  if (query.isLoading) {
    subtitle = 'Загружаем сценарии…';
  } else if (query.isError) {
    subtitle = 'Не удалось загрузить сценарии';
  }

  let body: ReactNode;
  if (query.isLoading) {
    body = <ScenariosListSkeleton />;
  } else if (query.isError) {
    body = (
      <ListState
        isRetrying={query.isFetching}
        onRetry={() => void query.refetch()}
        status="error"
        title="Не удалось загрузить сценарии"
      />
    );
  } else if (items.length === 0) {
    body = (
      <ListState
        actions={
          <Link className="btn btn--primary" to="/scenarios/new">
            <PlusIcon size={13} /> Новый сценарий
          </Link>
        }
        description={
          <>
            Создайте новый сценарий или положите .json-файлы в <code>data/scenarios/</code>.
          </>
        }
        status="empty"
        title="Папка сценариев пуста"
      />
    );
  } else if (filtered.length === 0) {
    body = <ListState description="Поиск не дал совпадений по имени, концепту или тегам." status="no-match" />;
  } else {
    body = (
      <div className="card-stack">
        {filtered.map((scenario) => (
          <ScenarioRow key={scenario.id} scenario={scenario} />
        ))}
      </div>
    );
  }

  return (
    <main className="main">
      <Topbar
        actions={
          <>
            <FileImportButton
              accept=".json,application/json"
              isPending={importMutation.isPending}
              onFile={handleImportFile}
              title="Импорт .json-сценария"
            />
            <Link className="btn btn--primary" to="/scenarios/new">
              <PlusIcon size={13} /> Новый сценарий
            </Link>
          </>
        }
        crumbs={[{ label: 'Сценарии', strong: true }]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">Сценарии</h1>
              <div className="page__sub">{subtitle}</div>
              {importError ? <div className="page__error">{importError}</div> : null}
            </div>
            <div className="row gap-8 page__actions">
              <div className="search search--wide">
                <SearchIcon size={13} />
                <input
                  autoComplete="off"
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  placeholder={SCENARIO_SEARCH_PLACEHOLDER}
                  value={search}
                />
              </div>
              <button
                className="btn btn--ghost-bordered"
                onClick={() => setSortMode((mode) => (mode === 'updated' ? 'name' : 'updated'))}
                type="button"
              >
                {sortMode === 'updated' ? 'Активность ↓' : 'По имени'}
              </button>
            </div>
          </div>
          <FilterChips
            active={activeTags}
            className="mt-8"
            onClear={() => setActiveTags([])}
            onToggle={(tag) => setActiveTags((current) => toggleTag(current, tag))}
            options={tagCloud}
          />
        </div>
        <div className="page__body">{body}</div>
      </div>
    </main>
  );
}
