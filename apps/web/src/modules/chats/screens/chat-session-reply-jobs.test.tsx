import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildReplyJob } from '../../../test-support/generation-job-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { type HeldReplyStart, type ReplyJobServer, serveReplyJobs } from '../../../test-support/serve-reply-jobs';
import { type EventSourceStub, stubEventSource } from '../../../test-support/stub-event-source';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const OTHER_CHAT_ID = 'chat-2';
const QUESTION = 'Что на маяке?';
const REPLY = 'Там горит свет.';
const OTHER_MESSAGE = 'Другой чат';
const DRAFT = 'Кто его зажёг?';
const MODEL_DOWN = 'Модель недоступна.';
const TOO_LONG = 'Промпт не помещается в контекст модели: нужно 9000 токенов из 8192.';
const JOB_FAILED = 'Провайдер ответил 500.';

interface OpenedChat {
  eventSources: EventSourceStub;
  open: (chatId: string) => void;
  server: ReplyJobServer;
}

async function openChat(): Promise<OpenedChat> {
  const eventSources = stubEventSource();
  stubResizeObserver();
  const server = serveReplyJobs({ [CHAT_ID]: [QUESTION, REPLY], [OTHER_CHAT_ID]: [OTHER_MESSAGE] });
  const view = await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} key={CHAT_ID} />);
  await screen.findByText(REPLY);
  await screen.findByRole('button', { name: 'Продолжить' });

  return {
    eventSources,
    open: (chatId) => view.rerender(<ChatSessionScreen chatId={chatId} key={chatId} />),
    server,
  };
}

function heldStart({ starts }: ReplyJobServer, order: number): Promise<HeldReplyStart> {
  return waitFor(() => {
    const start = starts[order - 1];
    if (!start) throw new Error(`Start ${order} was not requested.`);
    return start;
  });
}

function composer(): HTMLTextAreaElement {
  return screen.getByPlaceholderText<HTMLTextAreaElement>('Напишите сообщение…');
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function typeDraft(): void {
  fireEvent.change(composer(), { target: { value: DRAFT } });
}

async function sendDraftAndRefuse(server: ReplyJobServer, order: number, code: string, message: string) {
  typeDraft();
  fireEvent.click(button('Отправить'));
  const start = await heldStart(server, order);
  act(() => start.refuse(409, code, message));
  await screen.findByText(message);
}

async function finishJob({ eventSources, server }: OpenedChat, patch: object): Promise<void> {
  const job = { ...server.jobs[0], ...patch };
  await waitFor(() => expect(eventSources.opened.at(-1)?.isClosed).toBe(false));
  server.jobs = [Object.assign({}, server.jobs[0], patch)];
  act(() => eventSources.latest().emit('generation.job.updated', { job }));
  await screen.findByRole('button', { name: 'Отправить' });
}

describe('ChatSessionScreen reply jobs', () => {
  it('a double click on send sends the message once and shows it once', async () => {
    const { server } = await openChat();
    typeDraft();
    const send = button('Отправить');

    fireEvent.click(send);
    fireEvent.click(send);

    const start = await heldStart(server, 1);
    await screen.findByText(DRAFT);
    act(() => void start.accept());
    await screen.findByRole('button', { name: 'Остановить' });
    expect(server.starts).toHaveLength(1);
    expect(screen.getAllByText(DRAFT)).toHaveLength(1);
    expect(composer().value).toBe('');
  });

  it('locks every reply action while a start is pending and while its job runs', async () => {
    const chat = await openChat();
    typeDraft();
    expect(button('Отправить').disabled).toBe(false);
    expect(screen.getByTitle('Перегенерировать')).toBeDefined();

    fireEvent.click(button('Продолжить'));

    await waitFor(() => expect(button('Отправить').disabled).toBe(true));
    expect(screen.queryByRole('button', { name: 'Продолжить' })).toBeNull();
    expect(screen.queryByTitle('Перегенерировать')).toBeNull();
    const start = await heldStart(chat.server, 1);
    act(() => void start.accept());
    await screen.findByRole('button', { name: 'Остановить' });
    expect(screen.queryByRole('button', { name: 'Отправить' })).toBeNull();

    await finishJob(chat, { status: 'canceled' });

    expect(button('Отправить').disabled).toBe(false);
    expect(button('Продолжить')).toBeDefined();
    expect(composer().value).toBe(DRAFT);
  });

  it('a prompt that exceeds the context is refused in the server words and comes back to the composer', async () => {
    const { server } = await openChat();

    await sendDraftAndRefuse(server, 1, 'prompt_exceeds_context', TOO_LONG);

    await waitFor(() => expect(composer().value).toBe(DRAFT));
    await waitFor(() => expect(screen.queryByText(DRAFT, { ignore: 'textarea' })).toBeNull());
    expect(screen.getAllByText(TOO_LONG)).toHaveLength(1);
  });

  it('a regenerate clears the error of an earlier failed send, keeps its text and shows its own failure', async () => {
    const chat = await openChat();
    await sendDraftAndRefuse(chat.server, 1, 'provider_unavailable', MODEL_DOWN);

    fireEvent.click(await screen.findByTitle('Перегенерировать'));
    await waitFor(() => expect(screen.queryByText(MODEL_DOWN)).toBeNull());
    const regenerate = await heldStart(chat.server, 2);
    act(() => void regenerate.accept());
    await screen.findByRole('button', { name: 'Остановить' });
    expect(screen.queryByText(MODEL_DOWN)).toBeNull();
    expect(screen.getByText(REPLY)).toBeDefined();
    expect(composer().value).toBe(DRAFT);

    await finishJob(chat, { error: { code: 'provider_generation_failed', message: JOB_FAILED }, status: 'failed' });

    expect(await screen.findByText(JOB_FAILED)).toBeDefined();
    expect(screen.getByText(REPLY)).toBeDefined();
  });

  it('a send that fails after a regenerate succeeded shows its error', async () => {
    const chat = await openChat();
    fireEvent.click(await screen.findByTitle('Перегенерировать'));
    const regenerate = await heldStart(chat.server, 1);
    act(() => void regenerate.accept());
    await screen.findByRole('button', { name: 'Остановить' });
    await finishJob(chat, { status: 'completed' });

    await sendDraftAndRefuse(chat.server, 2, 'provider_unavailable', MODEL_DOWN);

    await waitFor(() => expect(composer().value).toBe(DRAFT));
  });

  it('a send refused because of a job from another tab shows that job and keeps the text', async () => {
    const { server } = await openChat();
    server.jobs = [buildReplyJob(CHAT_ID, 1)];

    await sendDraftAndRefuse(server, 1, 'active_generation_job_exists', 'В этом чате уже идёт генерация.');

    expect(await screen.findByRole('button', { name: 'Остановить' })).toBeDefined();
    expect(composer().value).toBe(DRAFT);
  });

  it('a failed stop is shown beside its job and not beside the next start', async () => {
    const chat = await openChat();
    fireEvent.click(button('Продолжить'));
    const first = await heldStart(chat.server, 1);
    act(() => void first.accept());
    chat.server.answerCancel = () =>
      Response.json({ code: 'provider_busy', message: 'Не удалось остановить.' }, { status: 409 });
    fireEvent.click(await screen.findByRole('button', { name: 'Остановить' }));
    await screen.findByText('Не удалось остановить.');

    await finishJob(chat, { status: 'completed' });
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    await heldStart(chat.server, 2);

    expect(screen.queryByText('Не удалось остановить.')).toBeNull();
  });

  it('a send refused after the user opened another chat waits in its own chat', async () => {
    const { open, server } = await openChat();
    typeDraft();
    fireEvent.click(button('Отправить'));
    const start = await heldStart(server, 1);

    open(OTHER_CHAT_ID);
    await screen.findByText(OTHER_MESSAGE);
    await act(async () => start.refuse(503, 'provider_unavailable', MODEL_DOWN));
    expect(composer().value).toBe('');
    expect(screen.queryByText(MODEL_DOWN)).toBeNull();

    open(CHAT_ID);
    await screen.findByText(MODEL_DOWN);
    expect(composer().value).toBe(DRAFT);
    expect(screen.getByText(REPLY)).toBeDefined();
  });
});
