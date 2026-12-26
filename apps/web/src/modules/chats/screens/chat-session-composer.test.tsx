import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NARROW_VIEWPORT_QUERY, TOUCH_ONLY_QUERY } from '../../../shared/lib/media-queries';
import { mediaQueryStub } from '../../../test-support/media-query-stub';
import { type OpenedChatScreen, openChatScreen } from '../../../test-support/open-chat-screen';
import { type ReplyJobServer, serveReplyJobs } from '../../../test-support/serve-reply-jobs';
import { chatSessionQueryKey } from '../queries/chat-session-query';
import { useChatPanelStore } from '../store/chat-panel-store';
import { NON_IMAGE_FILES_SKIPPED } from '../view-models/image-drop';

const CHAT_ID = 'chat-1';
const OTHER_CHAT_ID = 'chat-2';
const QUESTION = 'Что на маяке?';
const REPLY = 'Там горит свет.';
const DRAFT = 'Кто его зажёг? \u{1F30A}';
const MODEL_DOWN = 'Модель недоступна.';
const STALE_EDIT = 'Сообщение изменилось, правка не сохранена';
const PREVIEW_PATH = '/api/generation/chat-reply-preview';
const PICTURE = { id: 'mayak.png', mimeType: 'image/png', url: `/api/chats/${CHAT_ID}/attachments/mayak.png` };

function file(name: string, type: string): File {
  return new File(['x'], name, { type });
}

async function openChat(): Promise<OpenedChatScreen & { server: ReplyJobServer }> {
  const server = serveReplyJobs({ [CHAT_ID]: [QUESTION, REPLY], [OTHER_CHAT_ID]: ['Другой чат'] });
  server.answerFirst = ({ method, pathname }) =>
    method === 'POST' && pathname === `/api/chats/${CHAT_ID}/attachments`
      ? Response.json({ attachment: PICTURE }, { status: 201 })
      : undefined;
  const opened = await openChatScreen(server, CHAT_ID);
  await screen.findByRole('button', { name: 'Продолжить' });
  return { ...opened, server };
}

function composer(): HTMLTextAreaElement {
  return screen.getByPlaceholderText<HTMLTextAreaElement>('Напишите сообщение…');
}

function type(value: string): void {
  fireEvent.change(composer(), { target: { value } });
}

function dropOnTranscript(files: File[]): void {
  fireEvent.drop(screen.getByText(REPLY), { dataTransfer: { files, types: ['Files'] } });
}

async function refuseSend(server: ReplyJobServer): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
  const start = await server.heldStart(1);
  await act(async () => start.refuse(503, 'provider_unavailable', MODEL_DOWN));
  await screen.findByText(MODEL_DOWN);
}

function startEditing(message: string): HTMLTextAreaElement {
  const row = screen.getByText(message).closest<HTMLElement>('.bubble-row');
  if (!row) throw new Error(`No message row holds ${message}`);
  fireEvent.click(within(row).getByTitle('Редактировать'));
  return screen.getByDisplayValue<HTMLTextAreaElement>(message);
}

describe('ChatSessionScreen composer', () => {
  afterEach(() => useChatPanelStore.setState(useChatPanelStore.getInitialState()));

  it('Enter sends the draft and Shift+Enter does not', async () => {
    const { server } = await openChat();
    type(DRAFT);

    fireEvent.keyDown(composer(), { key: 'Enter', shiftKey: true });
    expect(composer().value).toBe(DRAFT);
    fireEvent.keyDown(composer(), { key: 'Enter' });

    const start = await server.heldStart(1);
    expect(start.body).toMatchObject({ chatId: CHAT_ID, message: DRAFT, mode: 'reply' });
    expect(composer().value).toBe('');
  });

  it('Enter on a touch-only device leaves the draft unsent', async () => {
    mediaQueryStub.matchOnly([TOUCH_ONLY_QUERY]);
    const { server } = await openChat();
    type(DRAFT);

    fireEvent.keyDown(composer(), { key: 'Enter' });

    expect(composer().value).toBe(DRAFT);
    expect(server.starts).toHaveLength(0);
  });

  it('an image dropped on the messages joins the draft, and a refused send puts text and image back', async () => {
    const { server } = await openChat();
    dropOnTranscript([file('маяк.png', 'image/png')]);
    await screen.findByTitle('Убрать изображение');
    type(DRAFT);

    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));
    const start = await server.heldStart(1);
    expect(start.body).toMatchObject({ message: DRAFT });
    expect(screen.queryByTitle('Убрать изображение')).toBeNull();
    expect(screen.getByAltText('Вложение сообщения')).toBeDefined();
    await act(async () => start.refuse(503, 'provider_unavailable', MODEL_DOWN));

    expect(await screen.findByText(MODEL_DOWN)).toBeDefined();
    expect(composer().value).toBe(DRAFT);
    expect(screen.getByTitle('Убрать изображение')).toBeDefined();
    await waitFor(() => expect(screen.queryByAltText('Вложение сообщения')).toBeNull());
  });

  it('the notice about a dropped file that is no image goes away with the next send', async () => {
    const { server } = await openChat();
    dropOnTranscript([file('лоция.pdf', 'application/pdf')]);
    expect(screen.getByText(NON_IMAGE_FILES_SKIPPED)).toBeDefined();
    type(DRAFT);

    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    expect(screen.queryByText(NON_IMAGE_FILES_SKIPPED)).toBeNull();
    await server.heldStart(1);
  });

  it('an open message edit locks send, and one that went stale is reported below the send error until closed', async () => {
    const { queryClient, server } = await openChat();
    type(DRAFT);
    await refuseSend(server);
    await waitFor(() => expect(screen.getAllByTitle('Редактировать')).toHaveLength(2));
    startEditing(QUESTION);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Продолжить' })).toBeNull();

    server.transcripts[CHAT_ID] = ['Кто на маяке?', REPLY];
    await act(() => queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(CHAT_ID) }));

    await screen.findByText(STALE_EDIT);
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      MODEL_DOWN,
      `${STALE_EDIT}Закрыть`,
    ]);
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(screen.queryByText(STALE_EDIT)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(false);
    expect(composer().value).toBe(DRAFT);
  });

  it('a viewport that turns narrow keeps the composer, an open edit and the focus where they are', async () => {
    await openChat();
    const composerBefore = composer();
    type(DRAFT);
    const editor = startEditing(QUESTION);
    fireEvent.change(editor, { target: { value: 'Кто на маяке?' } });
    editor.focus();

    act(() => mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]));

    expect(screen.getByRole('button', { name: 'Действия с чатом' })).toBeDefined();
    expect(screen.queryByText('Настройки чата')).toBeNull();
    expect(composer()).toBe(composerBefore);
    expect(screen.getByDisplayValue('Кто на маяке?')).toBe(editor);
    expect(document.activeElement).toBe(editor);
  });

  it('opening another chat carries over neither the draft, the edit, the send error nor the drop notice', async () => {
    const { open, server } = await openChat();
    type(DRAFT);
    await refuseSend(server);
    await waitFor(() => expect(screen.getAllByTitle('Редактировать')).toHaveLength(2));
    startEditing(QUESTION);
    dropOnTranscript([file('лоция.pdf', 'application/pdf')]);

    await open(OTHER_CHAT_ID);

    await screen.findByText('Другой чат');
    expect(composer().value).toBe('');
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    expect(screen.queryAllByRole('alert')).toEqual([]);
    expect(screen.queryByText(NON_IMAGE_FILES_SKIPPED)).toBeNull();
    expect((await screen.findByTitle<HTMLButtonElement>('Редактировать')).disabled).toBe(false);
  });

  it('a phone reads the estimate of a typed draft once, though the title and the composer both use it', async () => {
    mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]);
    const { server } = await openChat();
    const readsBefore = server.reads(PREVIEW_PATH);

    type('Кто');
    type(DRAFT);

    expect(await screen.findByText(/с черновиком 1%/u)).toBeDefined();
    expect(server.reads(PREVIEW_PATH)).toBe(readsBefore + 1);
    type('');
    expect(screen.queryByText(/с черновиком/u)).toBeNull();
    expect(screen.getByText(/контекст 1%/u)).toBeDefined();
  });

  it('a background read that fails and then works again brings back the open edit, the refused delete and the drop notice', async () => {
    const { queryClient, server } = await openChat();
    const answerAttachments = server.answerFirst;
    let isServerDown = false;
    server.answerFirst = (request) => {
      if (request.method === 'DELETE') return Response.json({ code: 'busy', message: 'Чат занят.' }, { status: 503 });
      if (isServerDown && request.pathname === `/api/chats/${CHAT_ID}`) return new Response('', { status: 500 });
      return answerAttachments(request);
    };
    const reread = () => act(() => queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(CHAT_ID) }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    dropOnTranscript([file('лоция.pdf', 'application/pdf')]);
    startEditing(QUESTION);
    fireEvent.click(screen.getByTitle('Удалить чат'));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));
    await screen.findByText('Чат занят.');

    isServerDown = true;
    await reread();
    expect(await screen.findByText('Не удалось открыть чат')).toBeDefined();
    isServerDown = false;
    await reread();

    expect(await screen.findByRole('button', { name: 'Сохранить' })).toBeDefined();
    expect(screen.getByText('Чат занят.')).toBeDefined();
    expect(screen.getByText(NON_IMAGE_FILES_SKIPPED)).toBeDefined();
  });
});
