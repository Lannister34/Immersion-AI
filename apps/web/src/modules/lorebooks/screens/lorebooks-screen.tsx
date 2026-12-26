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
import { importLorebook } from '../api/import-lorebook';
import { LorebookRow } from '../components/lorebook-row';
import { lorebookListQueryKey, lorebookListQueryOptions } from '../queries/lorebook-list-query';
import {
  LOREBOOK_ORDER,
  LOREBOOK_SEARCH_PLACEHOLDER,
  type LorebookSortMode,
  searchLorebooks,
} from '../view-models/lorebook-catalog';

const SORT_LABELS: Record<LorebookSortMode, string> = {
  updated: 'Активность ↓',
  name: 'По имени',
  entries: 'По записям',
};

const NEXT_SORT_MODE: Record<LorebookSortMode, LorebookSortMode> = {
  updated: 'name',
  name: 'entries',
  entries: 'updated',
};

function lorebookCountLabel(count: number): string {
  return `${pluralRu(count, ['лорбук', 'лорбука', 'лорбуков'])} в библиотеке`;
}

export function LorebooksScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(lorebookListQueryOptions());
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState<readonly string[]>([]);
  const [sortMode, setSortMode] = useState<LorebookSortMode>('updated');
  const [importError, setImportError] = useState<string | null>(null);
  const importMutation = useMutation({
    mutationFn: async (file: File) => importLorebook(await readImportFile(file)),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: lorebookListQueryKey });
      await navigate({ to: '/lorebooks/$lorebookId', params: { lorebookId: response.lorebook.id } });
    },
  });
  const handleImportFile = (file: File) => {
    const refusal = findImportFileRefusal(file);
    setImportError(refusal);
    if (refusal !== null) return;
    importMutation.mutate(file, {
      onError: (error) => setImportError(getApiErrorMessage(error, 'Не удалось импортировать лорбук.')),
    });
  };

  const items = query.data?.items ?? [];
  const tagCloud = useMemo(() => buildTagCloud(items), [items]);
  const filtered = useMemo(() => {
    const matched = filterByTags(searchLorebooks(items, search), activeTags);
    return [...matched].sort(LOREBOOK_ORDER[sortMode]);
  }, [items, search, activeTags, sortMode]);

  const sortLabel = SORT_LABELS[sortMode];
  const handleCycleSort = () => {
    setSortMode((mode) => NEXT_SORT_MODE[mode]);
  };

  let subtitle = lorebookCountLabel(items.length);
  if (query.isLoading) {
    subtitle = 'Загружаем лорбуки…';
  } else if (query.isError) {
    subtitle = 'Не удалось загрузить лорбуки';
  }

  let body: ReactNode;
  if (query.isLoading) {
    body = <ListState status="loading" />;
  } else if (query.isError) {
    body = (
      <ListState
        isRetrying={query.isFetching}
        onRetry={() => void query.refetch()}
        status="error"
        title="Не удалось загрузить лорбуки"
      />
    );
  } else if (items.length === 0) {
    body = (
      <ListState
        actions={
          <Link className="btn btn--primary" to="/lorebooks/new">
            <PlusIcon size={13} /> Новый лорбук
          </Link>
        }
        description={
          <>
            Создайте новый лорбук или положите .json-файлы в <code>data/worlds/</code>.
          </>
        }
        status="empty"
        title="Папка лорбуков пуста"
      />
    );
  } else if (filtered.length === 0) {
    body = <ListState description="Поиск не дал совпадений по имени или тегам." status="no-match" />;
  } else {
    body = (
      <div className="card card--clipped lorebook-list">
        <div className="lorebook-row lorebook-row--head">
          <span>Название</span>
          <span>Записей</span>
          <span>Теги</span>
          <span>Изменён</span>
          <span />
        </div>
        <div>
          {filtered.map((lorebook) => (
            <LorebookRow key={lorebook.id} lorebook={lorebook} />
          ))}
        </div>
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
              title="Импорт .json-лорбука"
            />
            <Link className="btn btn--primary" to="/lorebooks/new">
              <PlusIcon size={13} /> Новый лорбук
            </Link>
          </>
        }
        crumbs={[{ label: 'Лорбуки', strong: true }]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">Лорбуки</h1>
              <div className="page__sub">{subtitle}</div>
              {importError ? <div className="page__error">{importError}</div> : null}
            </div>
            <div className="row gap-8 page__actions">
              <div className="search search--wide">
                <SearchIcon size={13} />
                <input
                  autoComplete="off"
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  placeholder={LOREBOOK_SEARCH_PLACEHOLDER}
                  value={search}
                />
              </div>
              <button className="btn btn--ghost-bordered" onClick={handleCycleSort} type="button">
                {sortLabel}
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
