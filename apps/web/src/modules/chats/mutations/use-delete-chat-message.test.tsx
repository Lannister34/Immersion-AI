import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ChatScreenServer, serveChatScreen } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { chatReplyPromptPreviewQueryOptions } from '../../generation';
import { chatListQueryOptions } from '../queries/chat-list-query';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { useDeleteChatMessage } from './use-delete-chat-message';
import { useUpdateChatMessage } from './use-update-chat-message';

const CHAT_ID = 'chat-1';

interface DeleteServer extends ChatScreenServer {
  deletedIndexes: number[];
}

function serveTranscript(contents: readonly string[], { failDeletes = false } = {}): DeleteServer {
  const deletedIndexes: number[] = [];
  const neverAnswers = new Promise<Response>(() => {});

  const server = serveChatScreen(CHAT_ID, contents, ({ method, pathname }, transcript) => {
    const messageMatch = /^\/api\/chats\/chat-1\/messages\/(\d+)$/.exec(pathname);
    if (messageMatch && method === 'DELETE') {
      const messageIndex = Number(messageMatch[1]);
      deletedIndexes.push(messageIndex);
      if (failDeletes) {
        return Response.json({ code: 'internal_error', message: 'Сбой записи.' }, { status: 500 });
      }
      transcript.splice(messageIndex - 1, 1);
      return Response.json({ session: buildChatSession(CHAT_ID, transcript) });
    }
    if (messageMatch && method === 'PATCH') {
      return neverAnswers;
    }
    return undefined;
  });

  return { ...server, deletedIndexes };
}

function useChatScreenQueries() {
  const session = useQuery(chatSessionQueryOptions(CHAT_ID));
  const list = useQuery(chatListQueryOptions());
  const preview = useQuery(chatReplyPromptPreviewQueryOptions(CHAT_ID));
  const deleteMessage = useDeleteChatMessage(CHAT_ID);
  const updateMessage = useUpdateChatMessage(CHAT_ID);

  return {
    deleteMessage,
    updateMessage,
    isLoaded: session.isSuccess && list.isSuccess && preview.isSuccess,
    messages: session.data?.messages.map((message) => message.content),
  };
}

async function mountChatScreenQueries() {
  const rendered = await renderHookWithProviders(useChatScreenQueries);
  await waitFor(() => expect(rendered.result.current.isLoaded).toBe(true));
  return rendered;
}

const TWELVE = Array.from({ length: 12 }, (_, index) => `реплика ${index + 1}`);

describe('useDeleteChatMessage', () => {
  it('settles as soon as the delete answers, while the chat list and prompt preview are still refetching', async () => {
    const server = serveTranscript(TWELVE);
    const { result } = await mountChatScreenQueries();
    const listBefore = server.listRequests();
    const previewBefore = server.previewRequests();

    let settled = false;
    act(() => {
      void result.current.deleteMessage.deleteMessage(3).then(() => {
        settled = true;
      });
    });

    await waitFor(() => expect(settled).toBe(true));
    await waitFor(() => expect(result.current.deleteMessage.isPending).toBe(false));
    expect(result.current.messages).toEqual(TWELVE.filter((content) => content !== 'реплика 3'));
    expect(server.listRequests()).toBeGreaterThan(listBefore);
    expect(server.previewRequests()).toBeGreaterThan(previewBefore);
  });

  it('deletes exactly the chosen messages when five deletes follow one another', async () => {
    const server = serveTranscript(TWELVE);
    const { result } = await mountChatScreenQueries();
    const chosen = ['реплика 3', 'реплика 4', 'реплика 7', 'реплика 10', 'реплика 12'];

    for (const content of chosen) {
      const messageIndex = (result.current.messages ?? []).indexOf(content) + 1;
      await act(() => result.current.deleteMessage.deleteMessage(messageIndex));
      await waitFor(() => expect(result.current.messages).not.toContain(content));
      expect(result.current.deleteMessage.isPending).toBe(false);
    }

    const remaining = TWELVE.filter((content) => !chosen.includes(content));
    expect(server.deletedIndexes).toEqual([3, 3, 5, 7, 8]);
    expect(server.transcript).toEqual(remaining);
    expect(result.current.messages).toEqual(remaining);
  });

  it('refuses a second delete while one is in flight, so a shifted index never reaches the server', async () => {
    const server = serveTranscript(TWELVE);
    const { result } = await mountChatScreenQueries();

    await act(async () => {
      await Promise.all([result.current.deleteMessage.deleteMessage(3), result.current.deleteMessage.deleteMessage(5)]);
    });

    expect(server.deletedIndexes).toEqual([3]);
    expect(server.transcript).toEqual(TWELVE.filter((content) => content !== 'реплика 3'));
  });

  it('refuses a delete while an edit of the same chat is in flight', async () => {
    const server = serveTranscript(TWELVE);
    const { result } = await mountChatScreenQueries();

    act(() => {
      result.current.updateMessage.mutate({ command: { content: 'правка' }, messageIndex: 2 });
    });
    await act(() => result.current.deleteMessage.deleteMessage(3));

    expect(server.deletedIndexes).toEqual([]);
    expect(server.transcript).toEqual(TWELVE);
  });

  it('restores the transcript and settles when the delete fails', async () => {
    serveTranscript(TWELVE, { failDeletes: true });
    const { result } = await mountChatScreenQueries();

    await act(() => expect(result.current.deleteMessage.deleteMessage(3)).rejects.toThrow());

    await waitFor(() => expect(result.current.deleteMessage.isPending).toBe(false));
    expect(result.current.messages).toEqual(TWELVE);
  });
});
