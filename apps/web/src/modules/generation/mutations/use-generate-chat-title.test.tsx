import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatListQueryOptions, chatSessionQueryOptions } from '../../chats/data';
import { useGenerateChatTitle } from './use-generate-chat-title';

const CHAT_ID = 'chat-1';
const GENERATED = 'Свет над бухтой';
const MANUAL = 'Моё название';

interface TitleServer {
  answerTitle: () => Response;
  listReads: number;
  sessionReads: number;
  title: string;
}

function chatTitled(title: string) {
  const session = buildChatSession(CHAT_ID, ['Привет']);
  return { ...session, chat: { ...session.chat, title } };
}

function serveTitle(answerTitle: (server: TitleServer) => Response): TitleServer {
  const server: TitleServer = {
    answerTitle: () => answerTitle(server),
    listReads: 0,
    sessionReads: 0,
    title: 'Тестовый чат',
  };
  stubFetch().mockImplementation(async (input) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === '/api/generation/chat-title') return server.answerTitle();
    if (pathname === '/api/chats') {
      server.listReads += 1;
      return Response.json({ items: [chatTitled(server.title).chat] });
    }
    server.sessionReads += 1;
    return Response.json(chatTitled(server.title));
  });
  return server;
}

async function generateTitle() {
  const { result } = await renderHookWithProviders(() => ({
    generate: useGenerateChatTitle(CHAT_ID),
    list: useQuery(chatListQueryOptions()),
    session: useQuery(chatSessionQueryOptions(CHAT_ID)),
  }));
  await waitFor(() => expect(result.current.session.isSuccess && result.current.list.isSuccess).toBe(true));
  act(() => result.current.generate.mutate());
  await waitFor(() => expect(result.current.generate.isIdle || result.current.generate.isPending).toBe(false));
  return { title: () => result.current.session.data?.chat.title };
}

describe('useGenerateChatTitle', () => {
  it('shows the generated title without reading the chat again and refreshes the chat list', async () => {
    const server = serveTitle(() => Response.json({ chat: chatTitled(GENERATED).chat, title: GENERATED }));

    const { title } = await generateTitle();

    await waitFor(() => expect(title()).toBe(GENERATED));
    await waitFor(() => expect(server.listReads).toBe(2));
    expect(server.sessionReads).toBe(1);
  });

  it('a title the user set meanwhile wins and is read from the server', async () => {
    const server = serveTitle((state) => {
      state.title = MANUAL;
      return Response.json({ code: 'chat_title_conflict', message: 'Чат уже переименован.' }, { status: 409 });
    });

    const { title } = await generateTitle();

    await waitFor(() => expect(title()).toBe(MANUAL));
    await waitFor(() => expect(server.listReads).toBe(2));
  });
});
