import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import type { ChatSummaryDto } from '@immersion/contracts/chats';
import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';
import { buildChatSummary } from '../../../test-support/chat-summary-fixture';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
import type { ChatListFilter } from '../view-models/chat-list-filter';
import { ChatListScreen } from './chat-list-screen';

const LIBRARY_PROMPT: LibraryPromptSummaryDto = {
  builtIn: true,
  id: 'builtin-game-master-by-image',
  keepWorldNotes: false,
  name: 'Гейм-мастер по картинке',
  preview: 'Встроенный текст.',
  revision: '2222222222222222',
  updatedAt: null,
};

const CREATED_CHAT = buildChatSummary({ title: 'Гейм-мастер по картинке' });

describe('ChatListScreen', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a chat from the library prompt chosen in «С промптом…» and opens it', async () => {
    const created: unknown[] = [];
    stubFetch().mockImplementation((input, init) => {
      const url = String(input);
      if (url.startsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [LIBRARY_PROMPT] }));
      if (init?.method === 'POST' && typeof init.body === 'string') {
        created.push(JSON.parse(init.body));
        return Promise.resolve(Response.json({ chat: CREATED_CHAT }, { status: 201 }));
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { router } = await renderWithProviders(<ChatListScreen filter={{ kind: 'all' }} onFilterChange={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Новый чат с промптом из библиотеки'), {
      target: { value: LIBRARY_PROMPT.id },
    });
    expect(created).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/chat-1'));
    expect(created).toEqual([{ systemPromptId: LIBRARY_PROMPT.id }]);
  });

  it('a chat creation that times out is sent once and asks the user to check whether it took effect', async () => {
    const fetch = stubFetch().mockImplementation((input, init) => {
      const url = String(input);
      if (url.startsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [LIBRARY_PROMPT] }));
      if (init?.method === 'POST') return hangUntilAborted(input, init);
      return Promise.resolve(Response.json({ items: [] }));
    });
    await renderWithProviders(<ChatListScreen filter={{ kind: 'all' }} onFilterChange={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Новый чат с промптом из библиотеки'), {
      target: { value: LIBRARY_PROMPT.id },
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));
    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS * 3);
    vi.useRealTimers();

    expect(
      await screen.findByText(
        'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
      ),
    ).toBeTruthy();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it('a chat import that times out is sent once and asks the user to check whether it took effect', async () => {
    const fetch = stubFetch().mockImplementation((input, init) => {
      if (init?.method === 'POST') return hangUntilAborted(input, init);
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { container } = await renderWithProviders(
      <ChatListScreen filter={{ kind: 'all' }} onFilterChange={vi.fn()} />,
    );
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (fileInput === null) throw new Error('The import file input is missing.');
    const file = new File(['{"role":"user","content":"Привет"}\n'], 'маяк.jsonl', { type: 'application/jsonl' });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitUntilPasses(() => expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS * 3);
    vi.useRealTimers();

    expect(
      await screen.findByText(
        'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
      ),
    ).toBeTruthy();
    expect(
      fetch.mock.calls.filter(([input, init]) => init?.method === 'POST' && String(input) === '/api/chats/import'),
    ).toHaveLength(1);
  });

  it('orders chats by title with numbers by value', async () => {
    const titled = (id: string, title: string): ChatSummaryDto => ({ ...CREATED_CHAT, id, title });
    stubFetch().mockImplementation((input) => {
      const isChatList = String(input).startsWith('/api/chats');
      return Promise.resolve(
        Response.json({ items: isChatList ? [titled('chat-10', 'Глава 10'), titled('chat-2', 'Глава 2')] : [] }),
      );
    });
    await renderWithProviders(<ChatListScreen filter={{ kind: 'all' }} onFilterChange={vi.fn()} />);
    await screen.findByText('Глава 10');

    fireEvent.click(screen.getByRole('button', { name: 'Активность ↓' }));

    expect(screen.getAllByText(/^Глава /u).map((element) => element.textContent)).toEqual(['Глава 2', 'Глава 10']);
  });
});

describe('ChatListScreen load failure', () => {
  it('loads the list again when the retry is pressed', async () => {
    let failuresLeft = 1;
    stubFetch().mockImplementation(async (input) => {
      if (!String(input).startsWith('/api/chats')) return Response.json({ items: [] });
      if (failuresLeft === 0) return Response.json({ items: [{ ...CREATED_CHAT, title: 'Ночь в гавани' }] });
      failuresLeft -= 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<ChatListScreen filter={{ kind: 'all' }} onFilterChange={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Ночь в гавани')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить чаты' })).toBeNull();
  });
});

interface FilteredChatListProps {
  initialFilter: ChatListFilter;
}

function FilteredChatList({ initialFilter }: FilteredChatListProps) {
  const [filter, setFilter] = useState(initialFilter);

  return <ChatListScreen filter={filter} onFilterChange={setFilter} />;
}

const LIBRARY_CHATS = [
  buildChatSummary({ id: 'chat-a', characterId: 'a.json', characterName: 'Лиара', title: 'Маяк' }),
  buildChatSummary({ id: 'chat-b', characterId: 'b.json', characterName: 'Лиара', title: 'Порт' }),
  buildChatSummary({ id: 'chat-free', title: 'Без персонажа' }),
];

const CARD_WITHOUT_CHATS: CharacterSummaryDto = {
  avatarUrl: null,
  chatCount: 0,
  id: 'шкипер.json',
  lastChatAt: null,
  name: 'Шкипер',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function serveLibrary(): void {
  stubFetch().mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/characters') return Response.json({ items: [CARD_WITHOUT_CHATS] });
    if (url.pathname !== '/api/chats') return Response.json({ items: [] });
    const text = url.searchParams.get('q') ?? '';
    return Response.json({ items: LIBRARY_CHATS.filter(({ title }) => title.includes(text)) });
  });
}

function pressedChips(): (string | null)[] {
  return screen.getAllByRole('button', { pressed: true }).map(({ textContent }) => textContent);
}

function openChatLinks(): number {
  return screen.queryAllByRole('link', { name: /^Открыть чат: / }).length;
}

describe('ChatListScreen character filter', () => {
  it('filters by the pressed chip, although another character has the same name, and back on a second press', async () => {
    serveLibrary();
    await renderWithProviders(<FilteredChatList initialFilter={{ kind: 'all' }} />);
    const [first] = await screen.findAllByRole('button', { name: 'Лиара 1' });
    if (first === undefined) throw new Error('The chip is missing.');

    fireEvent.click(first);

    expect(screen.getByText('Маяк')).toBeDefined();
    expect(screen.queryByText('Порт')).toBeNull();
    expect(pressedChips()).toEqual(['Лиара 1']);

    fireEvent.click(screen.getByRole('button', { name: 'Лиара 1', pressed: true }));

    expect(openChatLinks()).toBe(3);
    expect(pressedChips()).toEqual(['Все']);
  });

  it('keeps the active chip with its name when the search finds none of its chats', async () => {
    serveLibrary();
    await renderWithProviders(<FilteredChatList initialFilter={{ kind: 'character', characterId: 'a.json' }} />);
    await screen.findByText('Маяк');

    fireEvent.change(screen.getByPlaceholderText('Поиск по названию и тексту…'), { target: { value: 'Порт' } });

    expect(await screen.findByRole('button', { name: 'Лиара 0', pressed: true })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Лиара 1', pressed: false })).toBeDefined();
    expect(openChatLinks()).toBe(0);
  });

  it('names the active chip of a character without chats by its card, and «Все» drops the filter', async () => {
    serveLibrary();
    await renderWithProviders(
      <FilteredChatList initialFilter={{ kind: 'character', characterId: CARD_WITHOUT_CHATS.id }} />,
    );
    expect(await screen.findByRole('button', { name: 'Шкипер 0', pressed: true })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Все' }));

    expect(openChatLinks()).toBe(3);
    expect(screen.queryByRole('button', { name: 'Шкипер 0' })).toBeNull();
  });
});
