import type { ChatSummaryDto } from '@immersion/contracts/chats';
import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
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

const CREATED_CHAT: ChatSummaryDto = {
  characterAvatarUrl: null,
  characterId: null,
  characterName: null,
  createdAt: '2026-12-02T10:00:00.000Z',
  id: 'chat-1',
  lastMessagePreview: null,
  lorebookIds: [],
  messageCount: 0,
  scenarioId: null,
  scenarioName: null,
  title: 'Гейм-мастер по картинке',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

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
    const { router } = await renderWithProviders(<ChatListScreen characterFilter={null} />);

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
    await renderWithProviders(<ChatListScreen characterFilter={null} />);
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
    const { container } = await renderWithProviders(<ChatListScreen characterFilter={null} />);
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
    await renderWithProviders(<ChatListScreen characterFilter={null} />);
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
    await renderWithProviders(<ChatListScreen characterFilter={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Ночь в гавани')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить чаты' })).toBeNull();
  });
});
