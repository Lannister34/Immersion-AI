import {
  type ChatSessionDto,
  type ChatWorldNotesDto,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useWorldNotesEditor } from '../mutations/use-world-notes-editor';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../queries/chat-session-query';
import { WorldNotesSection } from './world-notes-section';

const CHAT_ID = 'gavan';
const NOTES_PATH = `/api/chats/${CHAT_ID}/world-notes`;
const DRAGON = '\u{1F409}';

interface RecordedRequest {
  body: unknown;
  method: string;
  url: string;
}

interface FakeChat {
  failNextSave: boolean;
  notes: ChatWorldNotesDto;
  requests: RecordedRequest[];
}

function notesOf(overrides: Partial<ChatWorldNotesDto>): ChatWorldNotesDto {
  return {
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
  const chat: FakeChat = { failNextSave: false, notes, requests: [] };
  stubFetch().mockImplementation(async (input, init) => {
    const url = decodeURIComponent(String(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    chat.requests.push({ body, method, url });

    if (url === `/api/chats/${CHAT_ID}` && method === 'GET') return Response.json(sessionWith(chat.notes));
    if (url.startsWith('/api/generation/')) return Response.json({}, { status: 404 });
    if (url === `${NOTES_PATH}/enabled` && method === 'PUT' && body) {
      chat.notes = { ...chat.notes, enabled: body.enabled === true };
      return Response.json(sessionWith(chat.notes));
    }
    if (url === NOTES_PATH && method === 'PUT' && body) {
      if (chat.failNextSave) {
        chat.failNextSave = false;
        return Response.json({ code: 'internal_error', message: 'Сервер недоступен.' }, { status: 500 });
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
      return Response.json(sessionWith(chat.notes));
    }
    return Response.json({ code: 'unexpected', message: 'unexpected' }, { status: 500 });
  });
  return chat;
}

function Host() {
  const { data } = useQuery(chatSessionQueryOptions(CHAT_ID));
  if (!data) return null;
  return <HostEditor notes={data.worldNotes} />;
}

interface HostEditorProps {
  notes: ChatWorldNotesDto;
}

function HostEditor({ notes }: HostEditorProps) {
  const editor = useWorldNotesEditor(CHAT_ID, notes);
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
    chat.failNextSave = true;
    await renderSection(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Показать заметки' }));
    fireEvent.change(notesText(), { target: { value: 'Моя правка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Сервер недоступен.'));
    expect(notesText().value).toBe('Моя правка');
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeTruthy();
  });
});
