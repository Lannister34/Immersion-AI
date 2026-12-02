import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatReplyPromptPreviewQueryOptions } from '../../generation';
import { chatListQueryOptions } from '../queries/chat-list-query';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { useDeleteChatMessage } from './use-delete-chat-message';
import { useUpdateChatMessage } from './use-update-chat-message';

const CHAT_ID = 'chat-1';

function messageOf(content: string, index: number): ChatMessageDto {
  return {
    attachments: [],
    content,
    createdAt: '2026-12-02T10:00:00.000Z',
    id: `${CHAT_ID}:${index + 1}`,
    reasoning: null,
    role: index % 2 === 0 ? 'user' : 'assistant',
    stoppedAtTokenLimit: false,
  };
}

function sessionOf(contents: readonly string[]): ChatSessionDto {
  return {
    characterAvatarUrl: null,
    characterId: null,
    characterName: null,
    chat: {
      characterAvatarUrl: null,
      characterId: null,
      characterName: null,
      createdAt: '2026-12-02T10:00:00.000Z',
      id: CHAT_ID,
      lastMessagePreview: contents.at(-1) ?? null,
      lorebookIds: [],
      messageCount: contents.length,
      scenarioId: null,
      scenarioName: null,
      title: 'Удаление подряд',
      updatedAt: '2026-12-02T10:00:00.000Z',
    },
    generationSettings: {
      additionalInstructions: null,
      samplerPresetId: null,
      sampling: {
        contextTrimStrategy: null,
        maxContextLength: null,
        maxTokens: null,
        minP: null,
        presencePenalty: null,
        repeatPenalty: null,
        repeatPenaltyRange: null,
        temperature: null,
        topK: null,
        topP: null,
      },
      systemPrompt: null,
    },
    lorebookIds: [],
    messages: contents.map(messageOf),
    scenarioId: null,
    scenarioName: null,
    userName: 'Миша',
  };
}

const PREVIEW = buildChatReplyPromptPreview({
  budgetStatus: 'fits',
  maxContextLength: 8192,
  maxTokens: 512,
  transcriptMessageCount: 12,
  trimmedMessageCount: 0,
});

interface TranscriptServer {
  deletedIndexes: number[];
  listRequests: () => number;
  previewRequests: () => number;
  transcript: string[];
}

function serveTranscript(contents: readonly string[], { failDeletes = false } = {}): TranscriptServer {
  const transcript = [...contents];
  const deletedIndexes: number[] = [];
  let listRequests = 0;
  let previewRequests = 0;
  const neverAnswers = new Promise<Response>(() => {});

  stubFetch().mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://web.test');
    const method = init?.method ?? 'GET';
    const deleteMatch = /^\/api\/chats\/chat-1\/messages\/(\d+)$/.exec(url.pathname);

    if (deleteMatch && method === 'DELETE') {
      const messageIndex = Number(deleteMatch[1]);
      deletedIndexes.push(messageIndex);
      if (failDeletes) {
        return Response.json({ code: 'internal_error', message: 'Сбой записи.' }, { status: 500 });
      }
      transcript.splice(messageIndex - 1, 1);
      return Response.json({ session: sessionOf(transcript) });
    }
    if (/^\/api\/chats\/chat-1\/messages\/\d+$/.test(url.pathname) && method === 'PATCH') {
      return neverAnswers;
    }
    if (url.pathname === '/api/chats/chat-1' && method === 'GET') {
      return Response.json(sessionOf(transcript));
    }
    if (url.pathname === '/api/chats' && method === 'GET') {
      listRequests += 1;
      return listRequests === 1 ? Response.json({ items: [sessionOf(transcript).chat] }) : neverAnswers;
    }
    if (url.pathname === '/api/generation/chat-reply-preview') {
      previewRequests += 1;
      return previewRequests === 1 ? Response.json(PREVIEW) : neverAnswers;
    }
    throw new Error(`Unexpected ${method} ${url.pathname}`);
  });

  return {
    deletedIndexes,
    listRequests: () => listRequests,
    previewRequests: () => previewRequests,
    transcript,
  };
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
