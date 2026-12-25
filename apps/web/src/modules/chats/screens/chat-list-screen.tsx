import type { ChatSummaryDto } from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES, CHAT_IMPORT_MAX_MEGABYTES } from '@immersion/contracts/fields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useDeferredValue, useMemo, useState } from 'react';

import { isApiProblem } from '../../../shared/api/api-error';
import { unconfirmedWriteMessage } from '../../../shared/api/unconfirmed-write-message';
import { compareLatestFirst, compareNames } from '../../../shared/lib/catalog-order';
import { formatRelative } from '../../../shared/lib/format-relative';
import { pluralRu } from '../../../shared/lib/plural';
import { readFileAsBase64 } from '../../../shared/lib/read-file-as-base64';
import { FileImportButton } from '../../../shared/ui/file-import-button';
import { FilterChips } from '../../../shared/ui/filter-chips';
import { PlusIcon, SearchIcon, SortIcon } from '../../../shared/ui/icons';
import { ListState } from '../../../shared/ui/list-state';
import { Topbar } from '../../../shared/ui/topbar';
import { useStartChat } from '../../chat-start';
import { importChat } from '../api/import-chat';
import { ChatListRow } from '../components/chat-list-row';
import { NewChatPromptSelect } from '../components/new-chat-prompt-select';
import { chatListQueryKey, chatListQueryOptions } from '../queries/chat-list-query';

const CREATE_CHAT_FAILED_MESSAGE = 'Не удалось создать чат. Проверьте, что API запущен, и попробуйте ещё раз.';

type ChatSortMode = 'updated' | 'name';

const CHAT_ORDER: Readonly<Record<ChatSortMode, (left: ChatSummaryDto, right: ChatSummaryDto) => number>> = {
  name: (left, right) => compareNames(left.title, right.title),
  updated: compareLatestFirst,
};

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
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<ChatSortMode>('updated');

  const applyCharacterFilter = (name: string | null) => {
    void navigate({ to: '/chat', search: name === null ? {} : { character: name } });
  };
  const [importNotice, setImportNotice] = useState<ImportNotice | null>(null);
  const deferredSearch = useDeferredValue(search);
  const chatListQuery = useQuery(chatListQueryOptions(deferredSearch));
  const startChat = useStartChat();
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

  const handleImportFile = (file: File) => {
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
    return [...filteredItems].sort(CHAT_ORDER[sortMode]);
  }, [allItems, characterFilter, sortMode]);

  const lastUpdated = allItems[0]?.updatedAt;

  let body: ReactNode;
  if (chatListQuery.isLoading) {
    body = <ChatListSkeleton />;
  } else if (chatListQuery.isError) {
    body = (
      <ListState
        isRetrying={chatListQuery.isFetching}
        onRetry={() => void chatListQuery.refetch()}
        status="error"
        title="Не удалось загрузить чаты"
      />
    );
  } else if (allItems.length === 0) {
    body = (
      <ListState
        actions={
          <>
            <button
              className="btn btn--primary"
              disabled={startChat.isPending}
              onClick={() => startChat.start({})}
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
          </>
        }
        description="Запустите свободный чат или начните разговор с готовым персонажем или сценарием."
        status="empty"
        title="Пока нет ни одного чата"
      />
    );
  } else if (filtered.length === 0) {
    body = <ListState description="Попробуйте изменить запрос или сбросить фильтры." status="no-match" />;
  } else {
    body = (
      <div className="chat-list">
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
            <FileImportButton
              accept=".jsonl,.json,application/x-ndjson,application/json"
              isPending={importMutation.isPending}
              onFile={handleImportFile}
              title="Импорт чата из файла .jsonl"
            />
            <NewChatPromptSelect
              disabled={startChat.isPending}
              onStart={(promptId) => startChat.start({ systemPromptId: promptId })}
            />
            <button
              className="btn btn--primary"
              disabled={startChat.isPending}
              onClick={() => {
                startChat.start({});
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
                <div className="page__error">{getImportErrorMessage(importMutation.error)}</div>
              ) : null}
              {importNotice ? (
                <div className="row gap-8 page__notice">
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
          <FilterChips
            active={characterFilter === null ? [] : [characterFilter]}
            onClear={() => applyCharacterFilter(null)}
            onToggle={(name) => applyCharacterFilter(characterFilter === name ? null : name)}
            options={characterCounts}
          />
        </div>
        <div className="page__body">
          {body}
          {startChat.error ? (
            <div className="empty mt-16">
              <p>{unconfirmedWriteMessage(startChat.error) ?? CREATE_CHAT_FAILED_MESSAGE}</p>
            </div>
          ) : null}
        </div>
      </div>
    </main>
  );
}
