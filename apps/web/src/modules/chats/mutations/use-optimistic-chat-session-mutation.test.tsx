import type { ChatSessionDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatReplyPromptPreviewQueryOptions } from '../../generation';
import { applyChatSessionSnapshot } from '../queries/chat-session-cache';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../queries/chat-session-query';
import { useOptimisticChatSessionMutation } from './use-optimistic-chat-session-mutation';

const CHAT_ID = 'chat-1';
const SESSION_PATH = `/api/chats/${CHAT_ID}`;
const REFUSED = new Error('Сбой записи.');

interface HeldWrite {
  fail: () => void;
  mutationFn: (content: string) => Promise<ChatSessionDto>;
  succeed: (contents: readonly string[]) => void;
}

function holdWrite(): HeldWrite {
  const { promise, reject, resolve } = createDeferred<ChatSessionDto>();
  return {
    fail: () => reject(REFUSED),
    mutationFn: () => promise,
    succeed: (contents) => resolve(buildChatSession(CHAT_ID, contents)),
  };
}

interface TranscriptServer {
  contents: readonly string[];
  isPreviewHeld: boolean;
  previewSignals: AbortSignal[];
  readSession: (init?: RequestInit) => Promise<Response>;
  sessionReads: number;
}

function serveTranscript(contents: readonly string[]): TranscriptServer {
  const server: TranscriptServer = {
    contents,
    isPreviewHeld: false,
    previewSignals: [],
    readSession: async () => Response.json(buildChatSession(CHAT_ID, server.contents)),
    sessionReads: 0,
  };
  stubFetch().mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === SESSION_PATH) {
      server.sessionReads += 1;
      return server.readSession(init);
    }
    if (pathname === '/api/generation/chat-reply-preview') {
      if (init?.signal) server.previewSignals.push(init.signal);
      return server.isPreviewHeld
        ? hangUntilAborted(input, init)
        : Response.json(
            buildChatReplyPromptPreview({
              budgetStatus: 'fits',
              maxContextLength: 8192,
              maxTokens: 512,
              transcriptMessageCount: server.contents.length,
              trimmedMessageCount: 0,
            }),
          );
    }
    throw new Error(`Unexpected ${init?.method ?? 'GET'} ${pathname}`);
  });
  return server;
}

async function renderWrite(write: HeldWrite) {
  const rendered = await renderHookWithProviders(() => ({
    preview: useQuery(chatReplyPromptPreviewQueryOptions(CHAT_ID)),
    session: useQuery(chatSessionQueryOptions(CHAT_ID)),
    write: useOptimisticChatSessionMutation({
      applyOptimistic: (session, content: string) => ({
        ...session,
        messages: session.messages.map((message) => ({ ...message, content })),
      }),
      applyResponse: applyChatSessionSnapshot,
      chatId: CHAT_ID,
      mutationFn: write.mutationFn,
    }),
  }));
  await waitFor(() => expect(rendered.result.current.session.isSuccess).toBe(true));
  return {
    ...rendered,
    messages: () => rendered.result.current.session.data?.messages.map((message) => message.content),
  };
}

describe('useOptimisticChatSessionMutation', () => {
  it('shows the optimistic change at once', async () => {
    serveTranscript(['Привет']);
    const { messages, result } = await renderWrite(holdWrite());

    act(() => result.current.write.mutate('Правка'));

    await waitFor(() => expect(messages()).toEqual(['Правка']));
    expect(result.current.write.isPending).toBe(true);
  });

  it("cancelling before the optimistic write leaves this chat's previews running", async () => {
    const server = serveTranscript(['Привет']);
    server.isPreviewHeld = true;
    const { messages, result } = await renderWrite(holdWrite());

    act(() => result.current.write.mutate('Правка'));

    await waitFor(() => expect(messages()).toEqual(['Правка']));
    expect(server.previewSignals.map((signal) => signal.aborted)).toEqual([false]);
    expect(result.current.preview.isFetching).toBe(true);
  });

  it('replaces the cache with the server session on success and does not read it again', async () => {
    const server = serveTranscript(['Привет']);
    const write = holdWrite();
    const { messages, result } = await renderWrite(write);
    act(() => result.current.write.mutate('Правка'));
    await waitFor(() => expect(messages()).toEqual(['Правка']));

    act(() => write.succeed(['Правка сервера']));

    await waitFor(() => expect(result.current.write.isSuccess).toBe(true));
    await waitFor(() => expect(messages()).toEqual(['Правка сервера']));
    expect(server.sessionReads).toBe(1);
  });

  it('rolls back and then takes what the server holds, in case the failed request was applied', async () => {
    const server = serveTranscript(['Привет']);
    const write = holdWrite();
    const { messages, result } = await renderWrite(write);
    act(() => result.current.write.mutate('Правка'));
    await waitFor(() => expect(messages()).toEqual(['Правка']));
    const reread = createDeferred<Response>();
    server.readSession = () => reread.promise;

    act(() => write.fail());

    await waitFor(() => expect(result.current.write.isError).toBe(true));
    expect(result.current.write.error).toBe(REFUSED);
    await waitFor(() => expect(messages()).toEqual(['Привет']));
    await waitFor(() => expect(server.sessionReads).toBe(2));
    await act(async () => reread.resolve(Response.json(buildChatSession(CHAT_ID, ['Правка']))));
    await waitFor(() => expect(messages()).toEqual(['Правка']));
  });

  it('keeps the open chat readable when the server is gone and the re-read fails as well', async () => {
    const server = serveTranscript(['Привет']);
    const write = holdWrite();
    const { messages, queryClient, result } = await renderWrite(write);
    act(() => result.current.write.mutate('Правка'));
    await waitFor(() => expect(messages()).toEqual(['Правка']));
    server.readSession = () => Promise.reject(new TypeError('Failed to fetch'));

    act(() => write.fail());

    await waitFor(() => expect(server.sessionReads).toBe(2));
    await waitFor(() => expect(messages()).toEqual(['Привет']));
    expect(result.current.session.isError).toBe(false);
    expect(queryClient.getQueryState(chatSessionQueryKey(CHAT_ID))?.isInvalidated).toBe(true);
  });

  it('repeats a read that the optimistic write interrupted', async () => {
    const server = serveTranscript(['Привет']);
    const write = holdWrite();
    const { messages, queryClient, result } = await renderWrite(write);
    server.readSession = (init) => hangUntilAborted(SESSION_PATH, init);
    act(() => void queryClient.invalidateQueries({ exact: true, queryKey: chatSessionQueryKey(CHAT_ID) }));
    await waitFor(() => expect(server.sessionReads).toBe(2));

    act(() => result.current.write.mutate('Правка'));
    await waitFor(() => expect(messages()).toEqual(['Правка']));
    server.readSession = async () => Response.json(buildChatSession(CHAT_ID, ['Правка', 'Сохранённый ответ']));
    act(() => write.succeed(['Правка']));

    await waitFor(() => expect(messages()).toEqual(['Правка', 'Сохранённый ответ']));
  });
});
