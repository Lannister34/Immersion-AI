import {
  type ChatMessageDto,
  type ChatSessionDto,
  type ChatWorldNotesDto,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import type { WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred, type Deferred } from '../../../test-support/create-deferred';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { installManualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useWorldNotesEditor } from '../mutations/use-world-notes-editor';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../queries/chat-session-query';
import { WorldNotesSection } from './world-notes-section';

const CHAT_ID = 'gavan';
const NOTES_PATH = `/api/chats/${CHAT_ID}/world-notes`;
const UPDATE_PATH = `/api/generation/world-notes/${CHAT_ID}`;
const DRAGON = '\u{1F409}';
const queryIntervals = installManualQueryIntervals();

interface RecordedRequest {
  body: unknown;
  method: string;
  url: string;
}

interface FakeChat {
  nextSaveFailure: { code: string; message: string } | null;
  notes: ChatWorldNotesDto;
  readGate: Promise<void> | null;
  requests: RecordedRequest[];
  saveGate: Promise<void> | null;
  update: WorldNotesUpdateStatusDto;
}

function updateOf(overrides: Partial<WorldNotesUpdateStatusDto>): WorldNotesUpdateStatusDto {
  return { chatId: CHAT_ID, error: null, finishedAt: null, state: 'idle', ...overrides };
}

function notesOf(overrides: Partial<ChatWorldNotesDto>): ChatWorldNotesDto {
  return {
    behindTranscript: false,
    chronicle: { from: 0, to: 0 },
    coveredMessageCount: 2,
    enabled: true,
    pinned: '',
    revision: 3,
    text: 'Гавань: туман, маяк погас.',
    updatedAt: '2026-12-02T10:00:00.000Z',
    updatedBy: 'model',
    ...overrides,
  };
}

function sessionWith(notes: ChatWorldNotesDto): ChatSessionDto {
  return { ...buildChatSession(CHAT_ID, ['Привет', 'Здравствуй']), worldNotes: notes };
}

function serveChat(notes: ChatWorldNotesDto): FakeChat {
  const chat: FakeChat = {
    nextSaveFailure: null,
    notes,
    readGate: null,
    requests: [],
    saveGate: null,
    update: updateOf({}),
  };
  stubFetch().mockImplementation(async (input, init) => {
    const url = decodeURIComponent(String(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    chat.requests.push({ body, method, url });

    if (url === `/api/chats/${CHAT_ID}` && method === 'GET') {
      await chat.readGate;
      return Response.json(sessionWith(chat.notes));
    }
    if (url === UPDATE_PATH && method === 'GET') return Response.json({ status: chat.update });
    if (url === `${UPDATE_PATH}/refresh` && method === 'POST') {
      chat.update = updateOf({ state: 'queued' });
      return Response.json({ status: chat.update }, { status: 202 });
    }
    if (url.startsWith('/api/generation/')) return Response.json({}, { status: 404 });
    if (url === `${NOTES_PATH}/enabled` && method === 'PUT' && body) {
      chat.notes = { ...chat.notes, enabled: body.enabled === true };
      return Response.json(sessionWith(chat.notes));
    }
    if (url === NOTES_PATH && method === 'PUT' && body) {
      if (chat.nextSaveFailure) {
        const failure = chat.nextSaveFailure;
        chat.nextSaveFailure = null;
        return Response.json(failure, { status: 500 });
      }
      if (body.expectedRevision !== chat.notes.revision) {
        return Response.json(
          { code: 'world_notes_conflict', message: 'Заметки мира изменились, пока вы их правили.' },
          { status: 409 },
        );
      }
      chat.notes = {
        ...chat.notes,
        pinned: String(body.pinned),
        revision: chat.notes.revision + 1,
        text: String(body.text),
        updatedBy: 'user',
      };
      await chat.saveGate;
      return Response.json(sessionWith(chat.notes));
    }
    return Response.json({ code: 'unexpected', message: 'unexpected' }, { status: 500 });
  });
  return chat;
}

function Host() {
  const { data } = useQuery(chatSessionQueryOptions(CHAT_ID));
  if (!data) return null;
  return <HostEditor messages={data.messages} notes={data.worldNotes} />;
}

interface HostEditorProps {
  messages: ChatMessageDto[];
  notes: ChatWorldNotesDto;
}

function HostEditor({ messages, notes }: HostEditorProps) {
  const editor = useWorldNotesEditor(CHAT_ID, notes, messages);
  return <WorldNotesSection editor={editor} />;
}

async function renderSection(chat: FakeChat) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), sessionWith(chat.notes));
  const rendered = await renderWithProviders(<Host />, { queryClient });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  return { ...rendered, queryClient };
}

function notesText(): HTMLTextAreaElement {
  return screen.getByLabelText('Заметки') as HTMLTextAreaElement;
}

function writes(chat: FakeChat): RecordedRequest[] {
  return chat.requests.filter((request) => request.method !== 'GET');
}

function sessionReads(chat: FakeChat): number {
  return chat.requests.filter(({ method, url }) => method === 'GET' && url === `/api/chats/${CHAT_ID}`).length;
}

async function saveWhileAnotherWriteMovesTheCache(chat: FakeChat, queryClient: QueryClient): Promise<Deferred<void>> {
  const save = createDeferred<void>();
  const read = createDeferred<void>();
  chat.saveGate = save.promise;
  chat.readGate = read.promise;

  fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
  fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(chat.notes.revision).toBe(4));
  queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), {
    ...buildChatSession(CHAT_ID, ['Привет', 'Здравствуй', 'Кто здесь?']),
    worldNotes: notesOf({}),
  });
  save.resolve();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull());
  return read;
}

describe('WorldNotesSection', () => {
  it('stays collapsed with a status line, and an empty chat says the notes come after the first reply', async () => {
    const chat = serveChat(
      notesOf({ coveredMessageCount: null, revision: 0, text: '', updatedAt: null, updatedBy: null }),
    );
    await renderSection(chat);

    expect(screen.getByText('Пока пусто — модель запишет мир после первого ответа.')).toBeTruthy();
    expect(screen.queryByLabelText('Заметки')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    expect(notesText().value).toBe('');
    expect(notesText().maxLength).toBe(WORLD_NOTES_TEXT_MAX_LENGTH);
    expect((screen.getByLabelText('Закреплено вами') as HTMLTextAreaElement).maxLength).toBe(
      WORLD_NOTES_PINNED_MAX_LENGTH,
    );
    expect(writes(chat)).toEqual([]);
  });

  it('turns the notes off and on for this chat', async () => {
    const chat = serveChat(notesOf({}));
    await renderSection(chat);

    const toggle = screen.getByRole('checkbox', { name: 'Вести заметки мира' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);

    await waitFor(() => expect(toggle.checked).toBe(false));
    expect(screen.getByText('Выключены — модель не ведёт заметки в этом чате.')).toBeTruthy();
    expect(writes(chat)).toEqual([{ body: { enabled: false }, method: 'PUT', url: `${NOTES_PATH}/enabled` }]);
  });

  it('saves a non-ASCII edit at the size cap against the revision it started from', async () => {
    const chat = serveChat(notesOf({}));
    await renderSection(chat);
    const atCap = `${DRAGON} Маяк`.padEnd(WORLD_NOTES_TEXT_MAX_LENGTH, 'ё');

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: atCap } });
    fireEvent.change(screen.getByLabelText('Закреплено вами'), { target: { value: 'Мария — дочь смотрителя.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull());
    expect(writes(chat)).toEqual([
      {
        body: { expectedRevision: 3, pinned: 'Мария — дочь смотрителя.', text: atCap },
        method: 'PUT',
        url: NOTES_PATH,
      },
    ]);
    expect(notesText().value).toBe(atCap);
    expect(screen.getByText(/^Изменены вами/)).toBeTruthy();
  });

  it('drops an edit on cancel without writing anything', async () => {
    const chat = serveChat(notesOf({}));
    await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Черновик' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));

    expect(notesText().value).toBe('Гавань: туман, маяк погас.');
    expect(writes(chat)).toEqual([]);
  });

  it('never saves over notes the model rewrote meanwhile unless asked, then overwrites only on a click', async () => {
    const chat = serveChat(notesOf({}));
    await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
    chat.notes = notesOf({ revision: 4, text: 'Модель: маяк снова горит.' });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('изменились, пока вы их правили'));
    expect(chat.notes.text).toBe('Модель: маяк снова горит.');
    expect(notesText().value).toBe('Моя правка');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить поверх' }));

    await waitFor(() => expect(chat.notes.text).toBe('Моя правка'));
    expect(writes(chat).map((request) => request.body)).toEqual([
      { expectedRevision: 3, pinned: '', text: 'Моя правка' },
      { expectedRevision: 4, pinned: '', text: 'Моя правка' },
    ]);
  });

  it('shows the saved notes and edits from them while another write keeps the answer out of the cache', async () => {
    const chat = serveChat(notesOf({}));
    const { queryClient } = await renderSection(chat);
    const read = await saveWhileAnotherWriteMovesTheCache(chat, queryClient);

    expect(queryClient.getQueryData(chatSessionQueryKey(CHAT_ID))).toHaveProperty('worldNotes.revision', 3);
    expect(notesText().value).toBe('Моя правка');

    fireEvent.change(notesText(), { target: { value: 'Моя правка, дополненная' } });
    read.resolve();
    await waitFor(() =>
      expect(queryClient.getQueryData(chatSessionQueryKey(CHAT_ID))).toHaveProperty('worldNotes.revision', 4),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(chat.notes.text).toBe('Моя правка, дополненная'));
    expect(writes(chat).map((request) => request.body)).toEqual([
      { expectedRevision: 3, pinned: '', text: 'Моя правка' },
      { expectedRevision: 4, pinned: '', text: 'Моя правка, дополненная' },
    ]);
  });

  it('lets go of the saved notes when a save is refused, so notes put back to an older revision can be saved over', async () => {
    const chat = serveChat(notesOf({}));
    const { queryClient } = await renderSection(chat);
    const read = await saveWhileAnotherWriteMovesTheCache(chat, queryClient);
    chat.notes = notesOf({});
    read.resolve();

    fireEvent.change(notesText(), { target: { value: 'Вторая правка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    const overwrite = await screen.findByRole('button', { name: 'Сохранить поверх' });
    await waitFor(() => expect(overwrite).toHaveProperty('disabled', false));
    fireEvent.click(overwrite);

    await waitFor(() => expect(chat.notes.text).toBe('Вторая правка'));
    expect(writes(chat).map((request) => request.body)).toEqual([
      { expectedRevision: 3, pinned: '', text: 'Моя правка' },
      { expectedRevision: 4, pinned: '', text: 'Вторая правка' },
      { expectedRevision: 3, pinned: '', text: 'Вторая правка' },
    ]);
  });

  it('keeps the saved notes when a save is refused and the re-read fails, so older notes do not come back', async () => {
    const chat = serveChat(notesOf({}));
    const { queryClient } = await renderSection(chat);
    const read = await saveWhileAnotherWriteMovesTheCache(chat, queryClient);
    chat.notes = notesOf({ revision: 5, text: 'Модель: маяк снова горит.' });
    const readsBefore = sessionReads(chat);

    fireEvent.change(notesText(), { target: { value: 'Вторая правка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(sessionReads(chat)).toBe(readsBefore + 1));
    read.reject(new TypeError('Failed to fetch'));
    const takeNewVersion = await screen.findByRole('button', { name: 'Взять новую версию' });
    await waitFor(() => expect(takeNewVersion).toHaveProperty('disabled', false));
    fireEvent.click(takeNewVersion);

    expect(queryClient.getQueryData(chatSessionQueryKey(CHAT_ID))).toHaveProperty('worldNotes.revision', 3);
    expect(notesText().value).toBe('Моя правка');
  });

  it('flags a model update that lands during an edit and takes the model version on a click', async () => {
    const chat = serveChat(notesOf({}));
    const { queryClient } = await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
    chat.notes = notesOf({ revision: 4, text: 'Модель: маяк снова горит.' });
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), sessionWith(chat.notes));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Взять новую версию' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Взять новую версию' }));

    expect(notesText().value).toBe('Модель: маяк снова горит.');
    expect(writes(chat)).toEqual([]);
  });

  it('keeps the edit and shows the reason when a save fails', async () => {
    const chat = serveChat(notesOf({}));
    chat.nextSaveFailure = { code: 'world_notes_unreadable', message: 'Заметки мира в файле чата повреждены.' };
    await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Заметки мира в файле чата повреждены.'));
    expect(notesText().value).toBe('Моя правка');
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeTruthy();
  });

  it('shows its own message, not the server text, when a save fails unexpectedly', async () => {
    const chat = serveChat(notesOf({}));
    chat.nextSaveFailure = { code: 'internal_error', message: 'Unexpected error.' };
    await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Не удалось сохранить заметки.'));
    expect(notesText().value).toBe('Моя правка');
  });

  it('says the model is updating the notes and offers no refresh meanwhile', async () => {
    const chat = serveChat(notesOf({ behindTranscript: true }));
    chat.update = updateOf({ state: 'running' });
    await renderSection(chat);

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Модель обновляет заметки…'));
    expect(screen.queryByRole('button', { name: 'Обновить сейчас' })).toBeNull();
  });

  it('shows the new notes once the model finishes, without any user action', async () => {
    const chat = serveChat(notesOf({ behindTranscript: true }));
    chat.update = updateOf({ state: 'running' });
    await renderSection(chat);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Модель обновляет заметки…'));

    chat.notes = notesOf({ revision: 4, text: 'Модель: маяк снова горит.' });
    chat.update = updateOf({ finishedAt: '2026-12-03T10:00:00.000Z' });
    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    expect(queryIntervals.fire()).toBe(1);

    await waitFor(() => expect(notesText().value).toBe('Модель: маяк снова горит.'));
    expect(screen.getByRole('status').textContent).toMatch(/^Обновлены моделью/);
    expect(writes(chat)).toEqual([]);
  });

  it('notices an update a continuation started, though the message count stays the same', async () => {
    const chat = serveChat(notesOf({ behindTranscript: true }));
    chat.update = updateOf({ error: 'Провайдер недоступен.', finishedAt: '2026-12-03T10:00:00.000Z', state: 'failed' });
    const { queryClient } = await renderSection(chat);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Не удалось обновить: Провайдер недоступен.'),
    );

    chat.update = updateOf({ state: 'running' });
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), {
      ...buildChatSession(CHAT_ID, ['Привет', 'Здравствуй, путник, входи же.']),
      worldNotes: chat.notes,
    });

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Модель обновляет заметки…'));
  });

  it('shows why an update failed and starts another one on request', async () => {
    const chat = serveChat(notesOf({ behindTranscript: true }));
    chat.update = updateOf({
      error: 'Модель не успела обновить заметки.',
      finishedAt: '2026-12-03T10:00:00.000Z',
      state: 'failed',
    });
    await renderSection(chat);

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Не удалось обновить: Модель не успела обновить заметки.'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Обновить сейчас' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Модель обновляет заметки…'));
    expect(writes(chat)).toEqual([{ body: {}, method: 'POST', url: `${UPDATE_PATH}/refresh` }]);
  });

  it('does not ask for the update status of a chat whose notes are off', async () => {
    const chat = serveChat(notesOf({ enabled: false }));
    await renderSection(chat);

    expect(screen.queryByRole('button', { name: 'Обновить сейчас' })).toBeNull();
    expect(chat.requests.some((request) => request.url === UPDATE_PATH)).toBe(false);
  });
});
