import type { ChatSessionDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ChatScreenServer, serveChatScreen } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../../chats/data';
import { chatReplyPromptPreviewQueryOptions } from '../queries/chat-reply-prompt-preview-query';
import { useGenerateFirstMessage } from './use-generate-first-message';

const CHAT_ID = 'chat-1';
const OPENING = 'Добро пожаловать на маяк.';

interface OpeningChat {
  answer: () => void;
  messages: () => string[] | undefined;
  receive: (session: ChatSessionDto) => void;
  server: ChatScreenServer;
}

async function generateOpening(): Promise<OpeningChat> {
  const generated = createDeferred<Response>();
  let requested = false;
  const server = serveChatScreen(CHAT_ID, [], ({ pathname }) => {
    if (pathname !== '/api/generation/first-message') return undefined;
    requested = true;
    return generated.promise;
  });
  const { queryClient, result } = await renderHookWithProviders(() => ({
    generate: useGenerateFirstMessage(CHAT_ID),
    preview: useQuery(chatReplyPromptPreviewQueryOptions(CHAT_ID)),
    session: useQuery(chatSessionQueryOptions(CHAT_ID)),
  }));
  await waitFor(() => expect(result.current.session.isSuccess && result.current.preview.isSuccess).toBe(true));
  act(() => result.current.generate.mutate());
  await waitFor(() => expect(requested).toBe(true));

  return {
    answer: () => act(() => generated.resolve(Response.json({ session: buildChatSession(CHAT_ID, [OPENING]) }))),
    messages: () => result.current.session.data?.messages.map((message) => message.content),
    receive: (session) => act(() => void queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), session)),
    server,
  };
}

describe('useGenerateFirstMessage', () => {
  it('shows the generated message and refreshes the prompt preview', async () => {
    const chat = await generateOpening();

    chat.answer();

    await waitFor(() => expect(chat.messages()).toEqual([OPENING]));
    await waitFor(() => expect(chat.server.previewRequests()).toBe(2));
  });

  it('does not write over messages that arrived during the generation', async () => {
    const chat = await generateOpening();
    chat.server.transcript.push('Сообщение из другой вкладки');
    chat.receive(buildChatSession(CHAT_ID, chat.server.transcript));

    chat.answer();

    await waitFor(() => expect(chat.server.previewRequests()).toBe(2));
    expect(chat.messages()).toEqual(['Сообщение из другой вкладки']);
  });
});
