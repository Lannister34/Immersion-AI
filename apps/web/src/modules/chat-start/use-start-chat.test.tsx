import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS } from '../../shared/api/request-timeouts';
import { buildChatSession } from '../../test-support/chat-session-fixture';
import { hangUntilAborted } from '../../test-support/hang-until-aborted';
import { renderHookWithProviders } from '../../test-support/render-with-providers';
import { stubFetch } from '../../test-support/stub-fetch';
import { chatListQueryOptions } from '../chats/queries/chat-list-query';
import { useStartChat } from './use-start-chat';

const CREATED_CHAT = buildChatSession('chat-1', []).chat;

interface ChatCreationServer {
  commands: unknown[];
}

function serveChatCreation(answers: Response[]): ChatCreationServer {
  const server: ChatCreationServer = { commands: [] };
  stubFetch().mockImplementation((_input, init) => {
    if (init?.method !== 'POST') {
      return Promise.resolve(Response.json({ items: server.commands.length === 0 ? [] : [CREATED_CHAT] }));
    }
    server.commands.push(JSON.parse(String(init.body)));
    const answer = answers.shift();
    if (!answer) throw new Error('The test arranged no answer for this chat creation.');
    return Promise.resolve(answer);
  });
  return server;
}

function createdChat(): Response {
  return Response.json({ chat: CREATED_CHAT }, { status: 201 });
}

function missingCharacter(): Response {
  return Response.json({ code: 'character_not_found', message: 'Персонаж не найден.' }, { status: 404 });
}

describe('useStartChat', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the new chat after it is created', async () => {
    const server = serveChatCreation([createdChat()]);
    const { result, router } = await renderHookWithProviders(() => useStartChat());

    act(() => result.current.start({ characterId: 'шкипер.json' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/chat-1'));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(server.commands).toEqual([{ characterId: 'шкипер.json' }]);
    expect(result.current.errorMessage).toBeNull();
  });

  it('starting refreshes the chat list', async () => {
    serveChatCreation([createdChat()]);
    const { result } = await renderHookWithProviders(() => ({
      list: useQuery(chatListQueryOptions()),
      startChat: useStartChat(),
    }));
    await waitFor(() => expect(result.current.list.data?.items).toEqual([]));

    act(() => result.current.startChat.start({}));

    await waitFor(() => expect(result.current.list.data?.items).toEqual([CREATED_CHAT]));
  });

  it('a failed start exposes the server message, stays on the page and lets the user start again', async () => {
    const server = serveChatCreation([missingCharacter(), createdChat()]);
    const { result, router } = await renderHookWithProviders(() => useStartChat());

    act(() => result.current.start({ characterId: 'gone.json' }));

    await waitFor(() => expect(result.current.errorMessage).toBe('Персонаж не найден.'));
    expect(result.current.isPending).toBe(false);
    expect(result.current.command).toEqual({ characterId: 'gone.json' });
    expect(router.state.location.pathname).toBe('/');

    act(() => result.current.start({ characterId: 'gone.json' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/chat-1'));
    expect(result.current.errorMessage).toBeNull();
    expect(server.commands).toHaveLength(2);
  });

  it('a failure whose text is not meant for the user shows the Russian fallback', async () => {
    serveChatCreation([Response.json({ code: 'internal_error', message: 'Internal server error.' }, { status: 500 })]);
    const { result } = await renderHookWithProviders(() => useStartChat());

    act(() => result.current.start({ scenarioId: 'gavan-noch' }));

    await waitFor(() => expect(result.current.errorMessage).toBe('Не удалось создать чат.'));
  });

  it('a start that times out asks the user to check whether the chat was created', async () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    const { result } = await renderHookWithProviders(() => useStartChat());

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => result.current.start({}));
    await act(() => vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS * 3));
    vi.useRealTimers();

    await waitFor(() =>
      expect(result.current.errorMessage).toBe(
        'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
      ),
    );
    expect(fetch).toHaveBeenCalledOnce();
  });
});
