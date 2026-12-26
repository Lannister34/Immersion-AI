import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useMemo, useState } from 'react';

import { pluralRu } from '../../../shared/lib/plural';
import { FileImportButton } from '../../../shared/ui/file-import-button';
import { PlusIcon, SearchIcon } from '../../../shared/ui/icons';
import { ListState } from '../../../shared/ui/list-state';
import { Topbar } from '../../../shared/ui/topbar';
import { createLibraryPrompt } from '../api/library-prompt-requests';
import { LibraryPromptRow } from '../components/library-prompt-row';
import { libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import {
  assertImportableLibraryPromptFile,
  LibraryPromptFileError,
  parseLibraryPromptFile,
} from '../lib/library-prompt-file';
import {
  libraryPromptDetailQueryKey,
  libraryPromptListQueryKey,
  libraryPromptListQueryOptions,
} from '../queries/library-prompt-queries';
import { LIBRARY_PROMPT_SEARCH_PLACEHOLDER, searchLibraryPrompts } from '../view-models/library-prompt-catalog';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';

const SKELETON_CARD_COUNT = 3;

export interface PromptLibraryScreenProps {
  chatStarter: LibraryPromptChatStarter;
}

function importErrorMessage(error: unknown): string {
  if (error instanceof LibraryPromptFileError) return error.message;
  return libraryPromptErrorMessage(error, 'Не удалось импортировать промпт.');
}

export function PromptLibraryScreen({ chatStarter }: PromptLibraryScreenProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(libraryPromptListQueryOptions());
  const [search, setSearch] = useState('');
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      assertImportableLibraryPromptFile(file);
      return createLibraryPrompt(parseLibraryPromptFile(await file.text(), file.name));
    },
    onSuccess: async (response) => {
      queryClient.setQueryData(libraryPromptDetailQueryKey(response.prompt.id), response);
      await queryClient.invalidateQueries({ queryKey: libraryPromptListQueryKey });
      await navigate({ params: { promptId: response.prompt.id }, to: '/prompts/$promptId' });
    },
  });

  const items = query.data?.items ?? [];
  const filtered = useMemo(() => searchLibraryPrompts(items, search), [items, search]);

  let subtitle = `${pluralRu(items.length, ['промпт', 'промпта', 'промптов'])} в библиотеке`;
  if (query.isLoading) subtitle = 'Загружаем промпты…';
  if (query.isError) subtitle = 'Не удалось загрузить промпты';

  let body: ReactNode;
  if (query.isLoading) {
    body = (
      <div className="card-stack">
        {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
          <div className="card scenario-row-skeleton scenario-row-skeleton--prompt" key={index} />
        ))}
      </div>
    );
  } else if (query.isError) {
    body = (
      <ListState
        isRetrying={query.isFetching}
        onRetry={() => void query.refetch()}
        status="error"
        title="Не удалось загрузить промпты"
      />
    );
  } else if (filtered.length === 0) {
    body = <ListState description="Поиск не дал совпадений по имени или началу текста." status="no-match" />;
  } else {
    body = (
      <div className="card-stack">
        {filtered.map((prompt) => (
          <LibraryPromptRow chatStarter={chatStarter} key={prompt.id} prompt={prompt} />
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
              accept=".json,.txt,.md,application/json,text/plain,text/markdown"
              isPending={importMutation.isPending}
              onFile={importMutation.mutate}
              title="Импорт промпта из .json, .txt или .md"
            />
            <Link className="btn btn--primary" to="/prompts/new">
              <PlusIcon size={13} /> <span className="btn__label">Новый промпт</span>
            </Link>
          </>
        }
        crumbs={[{ label: 'Промпты', strong: true }]}
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">Промпты</h1>
              <div className="page__sub">{subtitle}</div>
              <div className="muted page__note">
                Готовые системные промпты: чат берёт себе копию и отправляет её вместо собранного промпта. Персонаж и
                сценарий попадают в неё только через переменные.
              </div>
              {importMutation.isError ? (
                <div className="page__error" role="alert">
                  {importErrorMessage(importMutation.error)}
                </div>
              ) : null}
            </div>
            <div className="row gap-8 page__actions">
              <div className="search search--wide">
                <SearchIcon size={13} />
                <input
                  aria-label="Поиск промптов"
                  autoComplete="off"
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  placeholder={LIBRARY_PROMPT_SEARCH_PLACEHOLDER}
                  value={search}
                />
              </div>
            </div>
          </div>
        </div>
        <div className="page__body">{body}</div>
      </div>
    </main>
  );
}
