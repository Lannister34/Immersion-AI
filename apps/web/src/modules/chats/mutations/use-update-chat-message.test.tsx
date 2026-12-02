import { UpdateChatMessageCommandSchema } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ChatScreenServer, serveChatScreen } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { chatReplyPromptPreviewQueryOptions } from '../../generation';
import { chatListQueryOptions } from '../queries/chat-list-query';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { useUpdateChatMessage } from './use-update-chat-message';

const CHAT_ID = 'chat-1';

interface EditServer extends ChatScreenServer {
  editedIndexes: number[];
}

function serveTranscript(contents: readonly string[]): EditServer {
  const editedIndexes: number[] = [];

  const server = serveChatScreen(CHAT_ID, contents, ({ body, method, pathname }, transcript) => {
    const messageMatch = /^\/api\/chats\/chat-1\/messages\/(\d+)$/.exec(pathname);
    if (messageMatch && method === 'PATCH') {
      const messageIndex = Number(messageMatch[1]);
      editedIndexes.push(messageIndex);
      transcript[messageIndex - 1] = UpdateChatMessageCommandSchema.parse(body).content;
      return Response.json({ session: buildChatSession(CHAT_ID, transcript) });
    }
    return undefined;
  });

  return { ...server, editedIndexes };
}

function useChatScreenQueries() {
  const session = useQuery(chatSessionQueryOptions(CHAT_ID));
  const list = useQuery(chatListQueryOptions());
  const preview = useQuery(chatReplyPromptPreviewQueryOptions(CHAT_ID));
  const updateMessage = useUpdateChatMessage(CHAT_ID);

  return {
    updateMessage,
    isLoaded: session.isSuccess && list.isSuccess && preview.isSuccess,
    messages: session.data?.messages.map((message) => message.content),
  };
}

const TRANSCRIPT = ['привет', 'здравствуй', 'как дела?', 'хорошо'];

describe('useUpdateChatMessage', () => {
  it('settles as soon as the edit answers, while the chat list and prompt preview are still refetching', async () => {
    const server = serveTranscript(TRANSCRIPT);
    const { result } = await renderHookWithProviders(useChatScreenQueries);
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    const listBefore = server.listRequests();
    const previewBefore = server.previewRequests();

    let settled = false;
    act(() => {
      void result.current.updateMessage.mutateAsync({ command: { content: 'правка' }, messageIndex: 2 }).then(() => {
        settled = true;
      });
    });

    await waitFor(() => expect(settled).toBe(true));
    await waitFor(() => expect(result.current.updateMessage.isPending).toBe(false));
    expect(server.editedIndexes).toEqual([2]);
    expect(result.current.messages).toEqual(['привет', 'правка', 'как дела?', 'хорошо']);
    expect(server.listRequests()).toBeGreaterThan(listBefore);
    expect(server.previewRequests()).toBeGreaterThan(previewBefore);
  });
});
