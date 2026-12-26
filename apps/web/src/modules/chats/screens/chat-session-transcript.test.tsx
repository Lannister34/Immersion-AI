import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ChatScreenRequest } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { buildReplyJob } from '../../../test-support/generation-job-fixture';
import { type OpenedChatScreen, openChatScreen } from '../../../test-support/open-chat-screen';
import { type ReplyJobServer, serveReplyJobs } from '../../../test-support/serve-reply-jobs';

const CHAT_ID = 'chat-1';
const BRANCH_ID = 'chat-2';
const SESSION_PATH = `/api/chats/${CHAT_ID}`;
const QUESTION = 'Что на маяке?';
const REPLY = 'Там горит свет.';
const LATER = 'Держу курс на север.';

async function openChat(
  contents: string[],
  arrange: (server: ReplyJobServer) => void = () => undefined,
): Promise<OpenedChatScreen & { server: ReplyJobServer }> {
  const server = serveReplyJobs({ [CHAT_ID]: contents });
  arrange(server);
  const opened = await openChatScreen(server, CHAT_ID);
  await screen.findByPlaceholderText('Напишите сообщение…');
  return { ...opened, server };
}

function messageRow(message: string): HTMLElement {
  const row = screen.getByText(message).closest<HTMLElement>('.bubble-row');
  if (!row) throw new Error(`No message row holds ${message}`);
  return row;
}

describe('ChatSessionScreen messages', () => {
  it('delete, edit and branch each address the message they were started on', async () => {
    const writes: Pick<ChatScreenRequest, 'body' | 'method' | 'pathname'>[] = [];
    const { router } = await openChat([QUESTION, REPLY, LATER], (server) => {
      server.answerFirst = (request) => {
        const isBranch = request.pathname === `${SESSION_PATH}/branch`;
        if (!isBranch && !request.pathname.startsWith(`${SESSION_PATH}/messages/`)) return undefined;
        writes.push(request);
        if (isBranch) return Response.json({ chat: buildChatSession(BRANCH_ID, [QUESTION]).chat });
        const kept = request.method === 'DELETE' ? [QUESTION, LATER] : [QUESTION, 'Держу курс на юг.'];
        server.transcripts[CHAT_ID] = kept;
        return Response.json({ session: buildChatSession(CHAT_ID, kept) });
      };
    });

    fireEvent.click(within(messageRow(REPLY)).getByTitle('Удалить сообщение'));
    await waitFor(() => expect(screen.queryByText(REPLY)).toBeNull());
    await waitFor(() =>
      expect(within(messageRow(LATER)).getByTitle<HTMLButtonElement>('Редактировать').disabled).toBe(false),
    );
    fireEvent.click(within(messageRow(LATER)).getByTitle('Редактировать'));
    fireEvent.change(screen.getByDisplayValue(LATER), { target: { value: 'Держу курс на юг.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull());
    fireEvent.click(within(messageRow(QUESTION)).getByTitle('Разветвить с этой реплики'));
    expect(screen.getByDisplayValue('Тестовый чат (ветка)')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/chat/${BRANCH_ID}`));
    expect(writes).toEqual([
      { body: undefined, method: 'DELETE', pathname: `${SESSION_PATH}/messages/2` },
      { body: { content: 'Держу курс на юг.' }, method: 'PATCH', pathname: `${SESSION_PATH}/messages/2` },
      {
        body: { throughMessageIndex: 1, title: 'Тестовый чат (ветка)' },
        method: 'POST',
        pathname: `${SESSION_PATH}/branch`,
      },
    ]);
  });

  it('a transcript scrolled up stays where it is through typing, streamed text and a running job', async () => {
    const job = buildReplyJob(CHAT_ID, 1);
    const { container, eventSources, resizeObserver } = await openChat([QUESTION, REPLY], (server) => {
      server.jobs = [job];
    });
    await waitFor(() => expect(eventSources.opened).toHaveLength(1));
    const transcript = container.querySelector('.chat-screen__transcript');
    const column = container.querySelector('.chat-screen__transcript-column');
    if (!transcript || !column) throw new Error('The transcript is not on the screen.');
    Object.defineProperties(transcript, { clientHeight: { value: 500 }, scrollHeight: { value: 2000 } });
    act(() => resizeObserver.resize(column));
    expect(transcript.scrollTop).toBe(2000);

    transcript.scrollTop = 100;
    fireEvent.scroll(transcript);
    fireEvent.change(screen.getByPlaceholderText('Напишите сообщение…'), { target: { value: 'Кто его зажёг?' } });
    act(() => eventSources.latest().emit('chat.reply.delta', { channel: 'reply', delta: 'Смотритель', job }));
    act(() => resizeObserver.resize(column));

    expect(screen.getByText('Смотритель')).toBeDefined();
    expect(container.querySelector('.chat-screen__transcript')).toBe(transcript);
    expect(transcript.scrollTop).toBe(100);
  });

  it('an empty chat offers a first message, locks sending while it is generated and says why it failed', async () => {
    const answers = [createDeferred<Response>(), createDeferred<Response>()];
    let asked = 0;
    await openChat([], (server) => {
      server.answerFirst = ({ pathname }) => {
        if (pathname !== '/api/generation/first-message') return undefined;
        asked += 1;
        return answers[asked - 1]?.promise;
      };
    });
    expect(screen.getByText('В этом чате пока нет сообщений')).toBeDefined();
    fireEvent.change(screen.getByPlaceholderText('Напишите сообщение…'), { target: { value: 'Привет' } });
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' });
    expect(send.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Сгенерировать первое сообщение' }));
    const pending = await screen.findByRole<HTMLButtonElement>('button', { name: 'Генерируем…' });
    expect(pending.disabled).toBe(true);
    expect(send.disabled).toBe(true);
    answers[0]?.resolve(
      Response.json({ code: 'provider_unavailable', message: 'Модель недоступна.' }, { status: 503 }),
    );
    expect(await screen.findByText('Модель недоступна.')).toBeDefined();
    expect(send.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Сгенерировать первое сообщение' }));
    answers[1]?.resolve(Response.json({ session: buildChatSession(CHAT_ID, ['Свет на маяке погас.']) }));

    expect(await screen.findByText('Свет на маяке погас.')).toBeDefined();
    expect(screen.queryByText('В этом чате пока нет сообщений')).toBeNull();
    expect(asked).toBe(2);
  });
});
