import type { CreateChatCommand } from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES, CHAT_IMPORT_MAX_MEGABYTES } from '@immersion/contracts/fields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ChangeEvent, type ReactNode, useDeferredValue, useMemo, useRef, useState } from 'react';

import { Topbar } from '../../../app/layout/topbar';
import { isApiProblem } from '../../../shared/api/api-error';
import { unconfirmedWriteMessage } from '../../../shared/api/unconfirmed-write-message';
import { formatRelative } from '../../../shared/lib/format-relative';
import { pluralRu } from '../../../shared/lib/plural';
import { readFileAsBase64 } from '../../../shared/lib/read-file-as-base64';
import { PlusIcon, SearchIcon, SortIcon, UploadIcon } from '../../../shared/ui/icons';
import { createChat } from '../api/create-chat';
import { importChat } from '../api/import-chat';
import { chatListQueryKey, chatListQueryOptions } from '../queries/chat-list-query';
import { ChatListRow } from './chat-list-row';
import { NewChatPromptSelect } from './new-chat-prompt-select';

const CREATE_CHAT_FAILED_MESSAGE = 'Не удалось создать чат. Проверьте rewrite API и попробуйте ещё раз.';

class ImportFileTooLargeError extends Error {
  constructor() {
    super(`Import file exceeds the ${CHAT_IMPORT_MAX_MEGABYTES} MB limit.`);
    this.name = 'ImportFileTooLargeError';
  }
}

interface ImportNotice {
  chatId: string;
  importedMessages: number;
  skippedLines: number;
}

function getImportErrorMessage(error: unknown): string {
  if (error instanceof ImportFileTooLargeError) {
    return `Файл больше ${CHAT_IMPORT_MAX_MEGABYTES} МБ — импорт невозможен.`;
  }
  if (isApiProblem(error, 'invalid_chat_file')) {
    return 'Файл не похож на экспорт чата: в нём не нашлось ни одного сообщения.';
  }
  if (isApiProblem(error, 'chat_file_too_large')) {
    return `Файл слишком большой: лимит импорта — ${CHAT_IMPORT_MAX_MEGABYTES} МБ.`;
  }
  return unconfirmedWriteMessage(error) ?? 'Не удалось импортировать чат. Проверьте файл и повторите попытку.';
}

const CHAT_SKELETON_ROW_COUNT = 4;

function ChatListSkeleton() {
  return (
    <div
      style={{
        display: 'grid',
        gap: 1,
        background: 'var(--hairline)',
        border: '1px solid var(--hairline)',
        borderRadius: 'var(--r-md)',
        overflow: 'hidden',
      }}
    >
      {Array.from({ length: CHAT_SKELETON_ROW_COUNT }, (_, i) => (
        <div
          key={i}
          style={{
            display: 'grid',
            gridTemplateColumns: '40px minmax(0, 1.2fr) minmax(0, 2fr) 100px 80px',
            gap: 14,
            alignItems: 'center',
            padding: '12px 14px',
            background: 'var(--bg)',
          }}
        >
          <div className="avatar avatar--36" style={{ opacity: 0.4 }} />
          <div className="col" style={{ gap: 6 }}>
            <div style={{ height: 10, width: '40%', background: 'var(--surface-2)', borderRadius: 4 }} />
            <div style={{ height: 8, width: '70%', background: 'var(--surface-2)', borderRadius: 4 }} />
          </div>
          <div style={{ height: 10, width: '90%', background: 'var(--surface-2)', borderRadius: 4 }} />
          <div style={{ height: 10, width: 50, background: 'var(--surface-2)', borderRadius: 4, marginLeft: 'auto' }} />
          <div />
        </div>
      ))}
    </div>
  );
}

interface ChatListScreenProps {
  characterFilter: string | null;
}

export function ChatListScreen({ characterFilter }: ChatListScreenProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'updated' | 'name'>('updated');

  const applyCharacterFilter = (name: string | null) => {
    void navigate({ to: '/chat', search: name === null ? {} : { character: name } });
  };
  const [importNotice, setImportNotice] = useState<ImportNotice | null>(null);
  const deferredSearch = useDeferredValue(search);
  const chatListQuery = useQuery(chatListQueryOptions(deferredSearch));
  const createMutation = useMutation({
    mutationFn: (command: CreateChatCommand) => createChat(command),
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      await navigate({ to: '/chat/$chatId', params: { chatId: response.chat.id } });
    },
  });
  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > CHAT_IMPORT_MAX_BYTES) {
        throw new ImportFileTooLargeError();
      }
      const contentBase64 = await readFileAsBase64(file);
      return importChat({ contentBase64 });
    },
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      if (response.skippedLines === 0) {
        await navigate({ to: '/chat/$chatId', params: { chatId: response.chat.id } });
        return;
      }
      setImportNotice({
        chatId: response.chat.id,
        importedMessages: response.importedMessages,
        skippedLines: response.skippedLines,
      });
    },
  });

  const handleImportClick = () => {
    importInputRef.current?.click();
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setImportNotice(null);
    importMutation.mutate(file);
  };

  const allItems = chatListQuery.data?.items ?? [];

  const characterCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of allItems) {
      const key = item.characterName ?? 'Свободный';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).slice(0, 6);
  }, [allItems]);

  const filtered = useMemo(() => {
    const filteredItems = characterFilter
      ? allItems.filter((item) => (item.characterName ?? 'Свободный') === characterFilter)
      : allItems;
    const collator = new Intl.Collator('ru');
    return [...filteredItems].sort((left, right) => {
      if (sortMode === 'name') return collator.compare(left.title, right.title);
      return right.updatedAt.localeCompare(left.updatedAt);
    });
  }, [allItems, characterFilter, sortMode]);

  const lastUpdated = allItems[0]?.updatedAt;

  let body: ReactNode;
  if (chatListQuery.isLoading) {
    body = <ChatListSkeleton />;
  } else if (chatListQuery.isError) {
    body = (
      <div className="empty">
        <h2>Не удалось загрузить чаты</h2>
        <p>Проверьте rewrite API и повторите попытку.</p>
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className="empty">
        <h2>{allItems.length === 0 ? 'Пока нет ни одного чата' : 'Ничего не найдено'}</h2>
        <p>
          {allItems.length === 0
            ? 'Запустите свободный чат или начните разговор с готовым персонажем или сценарием.'
            : 'Попробуйте изменить запрос или сбросить фильтры.'}
        </p>
        {allItems.length === 0 ? (
          <div className="row gap-8 empty__actions">
            <button
              className="btn btn--primary"
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate({})}
              type="button"
            >
              <PlusIcon size={13} /> Свободный чат
            </button>
            <Link className="btn" to="/characters">
              Выбрать персонажа
            </Link>
            <Link className="btn" to="/scenarios">
              Выбрать сценарий
            </Link>
          </div>
        ) : null}
      </div>
    );
  } else {
    body = (
      <div
        style={{
          display: 'grid',
          gap: 1,
          background: 'var(--hairline)',
          border: '1px solid var(--hairline)',
          borderRadius: 'var(--r-md)',
          overflow: 'hidden',
        }}
      >
        {filtered.map((chat) => (
          <ChatListRow chat={chat} key={chat.id} />
        ))}
      </div>
    );
  }

  return (
    <main className="main">
      <Topbar
        crumbs={[{ label: 'Чаты', strong: true }]}
        actions={
          <>
            <input
              accept=".jsonl,.json,application/x-ndjson,application/json"
              hidden
              onChange={handleImportFileChange}
              ref={importInputRef}
              type="file"
            />
            <button
              className="btn"
              disabled={importMutation.isPending}
              onClick={handleImportClick}
              title="Импорт чата из файла .jsonl"
              type="button"
            >
              <UploadIcon size={13} />{' '}
              <span className="btn__label">{importMutation.isPending ? 'Импорт…' : 'Импорт'}</span>
            </button>
            <NewChatPromptSelect
              disabled={createMutation.isPending}
              onStart={(promptId) => createMutation.mutate({ systemPromptId: promptId })}
            />
            <button
              className="btn btn--primary"
              disabled={createMutation.isPending}
              onClick={() => {
                createMutation.mutate({});
              }}
              type="button"
            >
              <PlusIcon size={13} /> Новый чат
            </button>
          </>
        }
      />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div>
              <h1 className="page__title">Чаты</h1>
              <div className="page__sub">
                {chatListQuery.isLoading
                  ? 'Загружаем сессии…'
                  : pluralRu(allItems.length, ['чат', 'чата', 'чатов']) +
                    (lastUpdated ? ` · последняя активность ${formatRelative(lastUpdated)}` : '')}
              </div>
              {importMutation.isError ? (
                <div style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)', marginTop: 4 }}>
                  {getImportErrorMessage(importMutation.error)}
                </div>
              ) : null}
              {importNotice ? (
                <div
                  className="row gap-8"
                  style={{ alignItems: 'center', flexWrap: 'wrap', fontSize: 'var(--fz-xs)', marginTop: 4 }}
                >
                  <span>
                    Импортировано {importNotice.importedMessages} сообщений, {importNotice.skippedLines} строк пропущено
                    (не распознаны).
                  </span>
                  <button
                    className="btn"
                    onClick={() => {
                      void navigate({ to: '/chat/$chatId', params: { chatId: importNotice.chatId } });
                    }}
                    type="button"
                  >
                    Открыть чат
                  </button>
                </div>
              ) : null}
            </div>
            <div className="row gap-8 page__actions">
              <div className="search search--wide">
                <SearchIcon size={13} />
                <input
                  autoComplete="off"
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  placeholder="Поиск по названию и тексту…"
                  value={search}
                />
              </div>
              <button
                className="btn btn--ghost-bordered"
                onClick={() => setSortMode((mode) => (mode === 'updated' ? 'name' : 'updated'))}
                type="button"
              >
                <SortIcon size={13} /> {sortMode === 'updated' ? 'Активность ↓' : 'По имени'}
              </button>
            </div>
          </div>
          {characterCounts.length > 0 ? (
            <div className="filters">
              <button
                aria-pressed={characterFilter === null}
                className="filter-chip"
                data-active={characterFilter === null ? 'true' : 'false'}
                onClick={() => applyCharacterFilter(null)}
                type="button"
              >
                Все
              </button>
              {characterCounts.map(([name, count]) => (
                <button
                  aria-pressed={characterFilter === name}
                  className="filter-chip"
                  data-active={characterFilter === name ? 'true' : 'false'}
                  key={name}
                  onClick={() => applyCharacterFilter(characterFilter === name ? null : name)}
                  type="button"
                >
                  {name} <span className="dim">{count}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="page__body">
          {body}
          {createMutation.isError ? (
            <div className="empty" style={{ marginTop: 16 }}>
              <p>{unconfirmedWriteMessage(createMutation.error) ?? CREATE_CHAT_FAILED_MESSAGE}</p>
            </div>
          ) : null}
        </div>
      </div>
    </main>
  );
}
