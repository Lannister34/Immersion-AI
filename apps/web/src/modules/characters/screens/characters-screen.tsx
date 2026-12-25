import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type DragEvent, type ReactNode, useMemo, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { dragLeavesZone } from '../../../shared/lib/drag-leaves-zone';
import { readPreference, writePreference } from '../../../shared/lib/persisted-preference';
import { pluralRu } from '../../../shared/lib/plural';
import { readFileAsBase64 } from '../../../shared/lib/read-file-as-base64';
import { FileImportButton } from '../../../shared/ui/file-import-button';
import { GridIcon, ListIcon, PlusIcon, SearchIcon, SortIcon } from '../../../shared/ui/icons';
import { ListState } from '../../../shared/ui/list-state';
import { Topbar } from '../../../shared/ui/topbar';
import { importCharacterCard } from '../api/import-character-card';
import { CharacterCard } from '../components/character-card';
import { CharacterListRow } from '../components/character-list-row';
import { characterListQueryKey, characterListQueryOptions } from '../queries/character-list-query';
import {
  CHARACTER_ORDER,
  CHARACTER_SEARCH_PLACEHOLDER,
  type CharacterSortMode,
  searchCharacters,
} from '../view-models/character-catalog';

const CHARACTER_CARD_ACCEPT = '.png,image/png';

function characterCardsLabel(count: number): string {
  return `${pluralRu(count, ['карта', 'карты', 'карт'])} в библиотеке`;
}

type CharactersViewMode = 'grid' | 'list';

function readStoredViewMode(): CharactersViewMode {
  return readPreference('immersion.characters.view-mode') === 'list' ? 'list' : 'grid';
}

const CHARACTER_SKELETON_CARD_COUNT = 5;

function CharactersGridSkeleton() {
  return (
    <div className="char-grid">
      {Array.from({ length: CHARACTER_SKELETON_CARD_COUNT }, (_, index) => (
        <div className="card" key={index} style={{ aspectRatio: '3 / 4', padding: 0, background: 'var(--surface)' }} />
      ))}
    </div>
  );
}

interface CharactersListTableProps {
  characters: CharacterSummaryDto[];
}

function CharactersListTable({ characters }: CharactersListTableProps) {
  return (
    <section className="card card--clipped">
      <table className="tbl">
        <thead>
          <tr>
            <th>Персонаж</th>
            <th>Чаты</th>
            <th className="tbl__secondary">Изменён</th>
            <th className="tbl__actions" />
          </tr>
        </thead>
        <tbody>
          {characters.map((character) => (
            <CharacterListRow character={character} key={character.id} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function CharactersScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(characterListQueryOptions());
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<CharacterSortMode>('updated');
  const [viewMode, setViewMode] = useState<CharactersViewMode>(readStoredViewMode);

  const switchViewMode = (mode: CharactersViewMode) => {
    setViewMode(mode);
    writePreference('immersion.characters.view-mode', mode);
  };
  const [isDragActive, setDragActive] = useState(false);
  const items = query.data?.items ?? [];
  const filtered = useMemo(() => {
    return [...searchCharacters(items, search)].sort(CHARACTER_ORDER[sortMode]);
  }, [items, search, sortMode]);

  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const contentBase64 = await readFileAsBase64(file);
      return importCharacterCard({ contentBase64, fileName: file.name });
    },
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: characterListQueryKey });
      await navigate({ to: '/characters/$characterId', params: { characterId: response.character.id } });
    },
  });

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (dragLeavesZone(event)) {
      setDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = Array.from(event.dataTransfer.files).find((candidate) =>
      candidate.name.toLowerCase().endsWith('.png'),
    );
    if (file) {
      importMutation.mutate(file);
    }
  };

  const importErrorMessage = importMutation.error
    ? getApiErrorMessage(importMutation.error, 'Не удалось импортировать карточку.')
    : null;

  let subtitle = characterCardsLabel(items.length);
  if (query.isLoading) {
    subtitle = 'Загружаем карточки…';
  } else if (query.isError) {
    subtitle = 'Не удалось загрузить персонажей';
  }

  let body: ReactNode;
  if (query.isLoading) {
    body = <CharactersGridSkeleton />;
  } else if (query.isError) {
    body = (
      <ListState
        isRetrying={query.isFetching}
        onRetry={() => void query.refetch()}
        status="error"
        title="Не удалось загрузить карточки"
      />
    );
  } else if (items.length === 0) {
    body = (
      <ListState
        actions={
          <>
            <FileImportButton
              accept={CHARACTER_CARD_ACCEPT}
              isPending={importMutation.isPending}
              onFile={importMutation.mutate}
            >
              Импорт PNG
            </FileImportButton>
            <Link className="btn btn--primary" to="/characters/new">
              <PlusIcon size={13} /> Новый персонаж
            </Link>
          </>
        }
        description="Перетащите PNG-карточку SillyTavern в окно, нажмите «Импорт» или создайте нового персонажа."
        status="empty"
        title="Папка персонажей пуста"
      />
    );
  } else if (filtered.length === 0) {
    body = <ListState description="Поиск не дал совпадений по имени или файлу." status="no-match" />;
  } else if (viewMode === 'grid') {
    body = (
      <div className="char-grid">
        {filtered.map((character) => (
          <CharacterCard character={character} key={character.id} />
        ))}
      </div>
    );
  } else {
    body = <CharactersListTable characters={filtered} />;
  }

  return (
    <main
      className="main"
      data-dragging={isDragActive ? 'true' : 'false'}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Topbar
        actions={
          <>
            <FileImportButton
              accept={CHARACTER_CARD_ACCEPT}
              isPending={importMutation.isPending}
              onFile={importMutation.mutate}
              title="Импорт карточки PNG SillyTavern"
            />
            <Link className="btn btn--primary" to="/characters/new">
              <PlusIcon size={13} /> Новый персонаж
            </Link>
          </>
        }
        crumbs={[{ label: 'Персонажи', strong: true }]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">Персонажи</h1>
              <div className="page__sub">{subtitle}</div>
              {importErrorMessage ? <div className="page__error">{importErrorMessage}</div> : null}
            </div>
            <div className="row gap-8 page__actions">
              <div className="search">
                <SearchIcon size={13} />
                <input
                  autoComplete="off"
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  placeholder={CHARACTER_SEARCH_PLACEHOLDER}
                  value={search}
                />
              </div>
              <div className="row gap-2 card btn-group">
                <button
                  aria-pressed={viewMode === 'grid'}
                  className="btn btn--xs"
                  onClick={() => switchViewMode('grid')}
                  title="Вид: сетка"
                  type="button"
                >
                  <GridIcon size={12} />
                </button>
                <button
                  aria-pressed={viewMode === 'list'}
                  className="btn btn--xs"
                  onClick={() => switchViewMode('list')}
                  title="Вид: список"
                  type="button"
                >
                  <ListIcon size={12} />
                </button>
              </div>
              <div className="row gap-2 card btn-group">
                <button
                  className="btn btn--xs"
                  onClick={() => setSortMode((mode) => (mode === 'updated' ? 'name' : 'updated'))}
                  title={sortMode === 'updated' ? 'Сортировка: по дате' : 'Сортировка: по имени'}
                  type="button"
                >
                  <SortIcon size={12} />
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="page__body">{body}</div>
      </div>
    </main>
  );
}
