import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { expect } from 'vitest';

import { ChatSessionScreen } from '../modules/chats';
import { renderWithProviders } from './render-with-providers';
import type { ReplyJobServer } from './serve-reply-jobs';
import { type EventSourceStub, stubEventSource } from './stub-event-source';
import { type ResizeObserverStub, stubResizeObserver } from './stub-resize-observer';

const CHAT_QUERY_AREAS: readonly unknown[] = ['chats', 'generation'];

export interface OpenedChatScreen {
  container: HTMLElement;
  eventSources: EventSourceStub;
  open: (chatId: string) => Promise<void>;
  queryClient: QueryClient;
  resizeObserver: ResizeObserverStub;
  router: AnyRouter;
}

export async function openChatScreen(server: ReplyJobServer, chatId: string): Promise<OpenedChatScreen> {
  const eventSources = stubEventSource();
  const resizeObserver = stubResizeObserver();
  const { container, queryClient, rerender, router } = await renderWithProviders(
    <ChatSessionScreen chatId={chatId} key={chatId} />,
    { initialPath: `/chat/${chatId}` },
  );
  const readsSettled = async (openedChatId: string) => {
    const sessionPath = `/api/chats/${openedChatId}`;
    await waitFor(() => expect(server.reads(sessionPath)).toBeGreaterThan(0));
    await waitFor(() =>
      expect(queryClient.isFetching({ predicate: ({ queryKey: [area] }) => CHAT_QUERY_AREAS.includes(area) })).toBe(0),
    );
  };
  await readsSettled(chatId);

  return {
    container,
    eventSources,
    open: async (nextChatId) => {
      rerender(<ChatSessionScreen chatId={nextChatId} key={nextChatId} />);
      await readsSettled(nextChatId);
    },
    queryClient,
    resizeObserver,
    router,
  };
}
