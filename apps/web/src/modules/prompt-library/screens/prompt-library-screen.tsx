import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ChangeEvent, type ReactNode, useMemo, useRef, useState } from 'react';

import { pluralRu } from '../../../shared/lib/plural';
import { PlusIcon, SearchIcon, UploadIcon } from '../../../shared/ui/icons';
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
  const importInputRef = useRef<HTMLInputElement | null>(null);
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

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) importMutation.mutate(file);
  };

  const items = query.data?.items ?? [];
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => `${item.name} ${item.preview}`.toLowerCase().includes(needle));
  }, [items, search]);

  let subtitle = `${pluralRu(items.length, ['промпт', 'промпта', 'промптов'])} в библиотеке`;
  if (query.isLoading) subtitle = 'Загружаем промпты…';
  if (query.isError) subtitle = 'Не удалось загрузить промпты';

  let body: ReactNode;
  if (query.isLoading) {
    body = (
      <div style={{ display: 'grid', gap: 10 }}>
        {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
          <div className="card" key={index} style={{ height: 96, background: 'var(--surface)' }} />
        ))}
      </div>
    );
  } else if (query.isError) {
    body = (
      <div className="empty">
        <h2>Не удалось загрузить промпты</h2>
        <p>Проверьте API и повторите попытку.</p>
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className="empty">
        <h2>Ничего не найдено</h2>
        <p>Поиск не дал совпадений по имени или тексту.</p>
      </div>
    );
  } else {
    body = (
      <div style={{ display: 'grid', gap: 10 }}>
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
            <input
              accept=".json,.txt,.md,application/json,text/plain,text/markdown"
              hidden
              onChange={handleImportFileChange}
              ref={importInputRef}
              type="file"
            />
            <button
              className="btn"
              disabled={importMutation.isPending}
              onClick={() => importInputRef.current?.click()}
              title="Импорт промпта из .json, .txt или .md"
              type="button"
            >
              <UploadIcon size={13} />{' '}
              <span className="btn__label">{importMutation.isPending ? 'Импорт…' : 'Импорт'}</span>
            </button>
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
              <div className="muted" style={{ fontSize: 'var(--fz-xs)', marginTop: 4 }}>
                Готовые системные промпты: чат берёт себе копию и отправляет её как есть, без персонажа и сценария.
              </div>
              {importMutation.isError ? (
                <div role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)', marginTop: 4 }}>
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
                  placeholder="Имя или текст…"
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
