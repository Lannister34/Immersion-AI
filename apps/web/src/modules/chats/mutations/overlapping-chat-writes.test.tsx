import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { serveChatScreen } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { useDeleteChatMessage } from './use-delete-chat-message';
import { useUpdateChatMessage } from './use-update-chat-message';
import { useUpdateChatTitle } from './use-update-chat-title';

const CHAT_ID = 'chat-1';
const SESSION_PATH = `/api/chats/${CHAT_ID}`;
const TRANSCRIPT = ['Что на маяке?', 'Там горит свет'];
const TITLE = 'Тестовый чат';
const NEW_TITLE = 'Буря \u{1F30A}';

const refuse = (): Response => Response.json({ code: 'internal_error', message: 'Сбой записи.' }, { status: 500 });

function acceptRename(): Response {
  const { chat } = buildChatSession(CHAT_ID, TRANSCRIPT);
  return Response.json({ chat: { ...chat, title: NEW_TITLE } });
}

async function openChatThatCannotBeReread() {
  const messageWrite = createDeferred<Response>();
  const rename = createDeferred<Response>();
  let sessionReads = 0;
  serveChatScreen(CHAT_ID, TRANSCRIPT, ({ pathname }) => {
    if (pathname === `${SESSION_PATH}/title`) return rename.promise;
    if (pathname.startsWith(`${SESSION_PATH}/messages/`)) return messageWrite.promise;
    if (pathname !== SESSION_PATH) return undefined;
    sessionReads += 1;
    return sessionReads === 1 ? undefined : Promise.reject(new TypeError('Failed to fetch'));
  });

  const { result } = await renderHookWithProviders(() => ({
    deletion: useDeleteChatMessage(CHAT_ID),
    edit: useUpdateChatMessage(CHAT_ID),
    rename: useUpdateChatTitle(CHAT_ID),
    session: useQuery(chatSessionQueryOptions(CHAT_ID)),
  }));
  await waitFor(() => expect(result.current.session.isSuccess).toBe(true));

  return {
    answerMessageWrite: messageWrite.resolve,
    answerRename: rename.resolve,
    messages: () => result.current.session.data?.messages.map((message) => message.content),
    result,
    title: () => result.current.session.data?.chat.title,
  };
}

type OpenChat = Awaited<ReturnType<typeof openChatThatCannotBeReread>>;

async function refuseMessageWrite({ answerMessageWrite, result }: OpenChat): Promise<void> {
  act(() => answerMessageWrite(refuse()));
  await waitFor(() => expect(result.current.edit.isPending || result.current.deletion.isPending).toBe(false));
}

async function refuseRename({ answerRename, result }: OpenChat): Promise<void> {
  act(() => answerRename(refuse()));
  await waitFor(() => expect(result.current.rename.isError).toBe(true));
}

interface MessageWriteCase {
  name: string;
  shown: string[];
  write: (chat: OpenChat) => void;
}

const MESSAGE_WRITES: MessageWriteCase[] = [
  {
    name: 'edit',
    shown: ['Что на маяке?', 'Там темно'],
    write: ({ result }) => result.current.edit.mutate({ command: { content: 'Там темно' }, messageIndex: 2 }),
  },
  {
    name: 'delete',
    shown: ['Там горит свет'],
    write: ({ result }) => void result.current.deletion.deleteMessage(1).catch(() => undefined),
  },
];

describe.each(MESSAGE_WRITES)('a refused $name that a rename overlaps, when the re-read fails', ({ shown, write }) => {
  async function startBoth(): Promise<OpenChat> {
    const chat = await openChatThatCannotBeReread();
    act(() => write(chat));
    await waitFor(() => expect(chat.messages()).toEqual(shown));
    act(() => chat.result.current.rename.mutate({ title: NEW_TITLE }));
    await waitFor(() => expect(chat.title()).toBe(NEW_TITLE));
    return chat;
  }

  it('gives the transcript back and keeps the title that was saved', async () => {
    const chat = await startBoth();
    act(() => chat.answerRename(acceptRename()));
    await waitFor(() => expect(chat.result.current.rename.isSuccess).toBe(true));

    await refuseMessageWrite(chat);

    await waitFor(() => expect(chat.messages()).toEqual(TRANSCRIPT));
    expect(chat.title()).toBe(NEW_TITLE);
  });

  it.each([
    { order: 'the message write first', refusals: [refuseMessageWrite, refuseRename] },
    { order: 'the rename first', refusals: [refuseRename, refuseMessageWrite] },
  ])('gives the transcript and the title back when both are refused, $order', async ({ refusals }) => {
    const chat = await startBoth();

    for (const refuseNext of refusals) {
      await refuseNext(chat);
    }

    await waitFor(() => expect(chat.messages()).toEqual(TRANSCRIPT));
    expect(chat.title()).toBe(TITLE);
  });
});
