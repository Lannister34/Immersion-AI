import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createEditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { apiProblemError } from '../../../test-support/api-problem-error';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { libraryPromptDetailQueryKey } from '../queries/library-prompt-queries';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';
import { LibraryPromptEditorScreen } from './library-prompt-editor-screen';

const PROMPT_ID = 'Ведущий.json';

interface RecordedRequest {
  body: unknown;
  method: string;
}

function detail(text: string, revision: string, builtIn = false): LibraryPromptDetailDto {
  return {
    builtIn,
    createdAt: null,
    id: builtIn ? 'builtin-game-master-by-image' : PROMPT_ID,
    keepWorldNotes: builtIn,
    name: builtIn ? 'Гейм-мастер по картинке' : 'Ведущий',
    revision,
    text,
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
}

function serve(reads: LibraryPromptDetailDto[], putResponses: (Response | Promise<Response>)[]): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  let readIndex = 0;

  stubFetch().mockImplementation((input, init) => {
    const method = init?.method ?? 'GET';
    requests.push({ body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, method });
    if (String(input).endsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [] }));
    if (method === 'GET') {
      const prompt = reads[Math.min(readIndex, reads.length - 1)];
      readIndex += 1;
      return Promise.resolve(Response.json({ prompt }));
    }
    const response = putResponses.shift();
    return Promise.resolve(response ?? Response.json({ code: 'unexpected', message: 'unexpected' }, { status: 500 }));
  });

  return requests;
}

function idleStarter(overrides: Partial<LibraryPromptChatStarter> = {}): LibraryPromptChatStarter {
  return { error: null, failedPromptId: null, pendingPromptId: null, start: vi.fn(), ...overrides };
}

function textField(): HTMLTextAreaElement {
  return screen.getByLabelText(/Текст промпта/) as HTMLTextAreaElement;
}

describe('LibraryPromptEditorScreen', () => {
  it('shows a built-in prompt read-only, with a copy but no save or delete', async () => {
    const requests = serve([detail('Встроенный текст.', '1111111111111111', true)], []);
    const { container } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId="builtin-game-master-by-image" />,
    );

    await waitFor(() => expect(textField().value).toBe('Встроенный текст.'));
    expect(textField().readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Удалить/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Копия/ })).toBeTruthy();

    const form = container.querySelector('form') as HTMLFormElement;
    let browserSubmits = true;
    await act(async () => {
      browserSubmits = fireEvent.submit(form);
    });
    expect(browserSubmits).toBe(false);
    expect(requests.every((request) => request.method === 'GET')).toBe(true);
  });

  it('saves an edit with the revision it was read at', async () => {
    const requests = serve(
      [detail('Первая версия.', '1111111111111111')],
      [Response.json({ prompt: detail('Вторая версия.', '2222222222222222') })],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Вторая версия.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(requests.some((request) => request.method === 'PUT')).toBe(true));
    expect(requests.find((request) => request.method === 'PUT')?.body).toEqual({
      expectedRevision: '1111111111111111',
      keepWorldNotes: false,
      name: 'Ведущий',
      text: 'Вторая версия.',
    });
  });

  it('says what is malformed in a refused text and keeps it', async () => {
    const message = 'Ошибка в поле «Текст промпта» в библиотеке: блок {{#if …}} не закрыт — добавьте {{/if}}.';
    serve(
      [detail('Веди игру.', '1111111111111111')],
      [Response.json({ code: 'invalid_prompt_template', message }, { status: 422 })],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);
    await waitFor(() => expect(textField().value).toBe('Веди игру.'));

    fireEvent.change(textField(), { target: { value: 'Веди {{#if user}}игру.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText(message)).toBeDefined();
    expect(textField().value).toBe('Веди {{#if user}}игру.');
  });

  it('warns when the prompt changed meanwhile and overwrites only after asking, with the fresh revision', async () => {
    const requests = serve(
      [detail('Первая версия.', '1111111111111111'), detail('Версия из чата.', '3333333333333333')],
      [
        Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 }),
        Response.json({ prompt: detail('Моя правка.', '4444444444444444') }),
      ],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const overwrite = await screen.findByRole('button', { name: 'Перезаписать' });
    expect(screen.getByText(/изменился, пока он был открыт здесь/)).toBeTruthy();
    fireEvent.click(overwrite);

    await waitFor(() => expect(requests.filter((request) => request.method === 'PUT')).toHaveLength(2));
    expect(requests.filter((request) => request.method === 'PUT').map((request) => request.body)).toEqual([
      { expectedRevision: '1111111111111111', keepWorldNotes: false, name: 'Ведущий', text: 'Моя правка.' },
      { expectedRevision: '3333333333333333', keepWorldNotes: false, name: 'Ведущий', text: 'Моя правка.' },
    ]);
  });

  it('keeps the revision an unsaved edit started from when a refetch brings a newer one, so the save is refused', async () => {
    const requests = serve(
      [detail('Первая версия.', '1111111111111111'), detail('Версия из чата.', '3333333333333333')],
      [Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 })],
    );
    const { queryClient } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />,
    );

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    await queryClient.refetchQueries({ queryKey: libraryPromptDetailQueryKey(PROMPT_ID) });
    expect(queryClient.getQueryData(libraryPromptDetailQueryKey(PROMPT_ID))).toEqual({
      prompt: detail('Версия из чата.', '3333333333333333'),
    });
    expect(textField().value).toBe('Моя правка.');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByRole('button', { name: 'Перезаписать' })).toBeTruthy();
    expect(requests.find((request) => request.method === 'PUT')?.body).toEqual({
      expectedRevision: '1111111111111111',
      keepWorldNotes: false,
      name: 'Ведущий',
      text: 'Моя правка.',
    });
  });

  it('takes a refetched version and its revision while the form is unedited', async () => {
    const requests = serve(
      [detail('Первая версия.', '1111111111111111'), detail('Версия из чата.', '3333333333333333')],
      [Response.json({ prompt: detail('Моя правка.', '4444444444444444') })],
    );
    const { queryClient } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />,
    );

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    await queryClient.refetchQueries({ queryKey: libraryPromptDetailQueryKey(PROMPT_ID) });
    await waitFor(() => expect(textField().value).toBe('Версия из чата.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(requests.some((request) => request.method === 'PUT')).toBe(true));
    expect(requests.find((request) => request.method === 'PUT')?.body).toMatchObject({
      expectedRevision: '3333333333333333',
    });
  });

  it('shows why taking the library version failed instead of dropping the error', async () => {
    let reads = 0;
    stubFetch().mockImplementation((input, init) => {
      const method = init?.method ?? 'GET';
      if (String(input).endsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [] }));
      if (method === 'PUT') {
        return Promise.resolve(
          Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 }),
        );
      }
      reads += 1;
      if (reads === 1) return Promise.resolve(Response.json({ prompt: detail('Первая версия.', '1111111111111111') }));
      return Promise.resolve(Response.json({ code: 'library_prompt_not_found', message: 'gone' }, { status: 404 }));
    });
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Взять версию из библиотеки' }));

    expect(await screen.findByText('Такого промпта в библиотеке больше нет.')).toBeTruthy();
    expect(textField().value).toBe('Моя правка.');
  });

  it('starts a chat through the given starter and shows its failure', async () => {
    serve([detail('Первая версия.', '1111111111111111')], []);
    const start = vi.fn();
    const { rerender } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter({ start })} promptId={PROMPT_ID} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Начать чат/ }));
    expect(start).toHaveBeenCalledWith(PROMPT_ID);

    rerender(
      <LibraryPromptEditorScreen
        chatStarter={idleStarter({
          error: apiProblemError(404, 'library_prompt_not_found', 'gone'),
          failedPromptId: PROMPT_ID,
          start,
        })}
        promptId={PROMPT_ID}
      />,
    );
    expect(await screen.findByText('Такого промпта в библиотеке больше нет.')).toBeTruthy();
  });

  it('saves a restored draft with the revision the draft started from, not the one loaded now', async () => {
    const requests = serve(
      [detail('Версия из чата.', '3333333333333333')],
      [Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 })],
    );
    const editorDraftStore = createEditorDraftStore();
    editorDraftStore.write(
      'library-prompt',
      PROMPT_ID,
      { baseRevision: '1111111111111111', name: 'Ведущий', text: 'Черновая правка.' },
      '2026-11-30T10:00:00.000Z',
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />, {
      editorDraftStore,
    });

    await screen.findByText(/Восстановлен несохранённый черновик/);
    await screen.findByText(new RegExp(`· ${PROMPT_ID}$`));
    expect(textField().value).toBe('Черновая правка.');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByRole('button', { name: 'Перезаписать' })).toBeTruthy();
    expect(requests.find((request) => request.method === 'PUT')?.body).toEqual({
      expectedRevision: '1111111111111111',
      keepWorldNotes: false,
      name: 'Ведущий',
      text: 'Черновая правка.',
    });
  });

  it('says why reading the library version to overwrite failed', async () => {
    let reads = 0;
    stubFetch().mockImplementation((input, init) => {
      const method = init?.method ?? 'GET';
      if (String(input).endsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [] }));
      if (method === 'PUT') {
        return Promise.resolve(
          Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 }),
        );
      }
      reads += 1;
      if (reads === 1) return Promise.resolve(Response.json({ prompt: detail('Первая версия.', '1111111111111111') }));
      return Promise.resolve(Response.json({ code: 'library_prompt_unreadable', message: 'broken' }, { status: 500 }));
    });
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Перезаписать' }));

    expect(await screen.findByText('Файл промпта повреждён, поэтому он не перезаписывается.')).toBeTruthy();
    expect(textField().value).toBe('Моя правка.');
  });

  it('says why a delete failed and keeps asking', async () => {
    serve(
      [detail('Первая версия.', '1111111111111111')],
      [Response.json({ code: 'library_prompt_not_found', message: 'gone' }, { status: 404 })],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Удалить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Такого промпта в библиотеке больше нет.');
    expect(screen.getByRole('button', { name: 'Да, удалить' })).toBeTruthy();
    expect(textField().value).toBe('Первая версия.');
  });

  it('says why a copy failed', async () => {
    let reads = 0;
    stubFetch().mockImplementation((input) => {
      if (String(input).endsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [] }));
      reads += 1;
      if (reads === 1) return Promise.resolve(Response.json({ prompt: detail('Первая версия.', '1111111111111111') }));
      return Promise.resolve(Response.json({ code: 'library_prompt_not_found', message: 'gone' }, { status: 404 }));
    });
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    fireEvent.click(await screen.findByRole('button', { name: /Копия/ }));

    expect(await screen.findByText('Такого промпта в библиотеке больше нет.')).toBeTruthy();
  });

  it('offers no fields to type into until the prompt is loaded', async () => {
    stubFetch().mockImplementation(() => new Promise<Response>(() => {}));
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);

    expect(screen.getByRole('heading', { name: 'Загрузка…' })).toBeTruthy();
    expect(screen.queryByLabelText(/Название/)).toBeNull();
    expect(screen.queryByLabelText(/Текст промпта/)).toBeNull();
  });

  function button(name: string | RegExp): HTMLButtonElement {
    return screen.getByRole<HTMLButtonElement>('button', { name });
  }

  function nameField(): HTMLInputElement {
    return screen.getByLabelText<HTMLInputElement>(/Название/);
  }

  it('keeps text typed during a save unsaved and sends it with the revision that save returned', async () => {
    const answer = createDeferred<Response>();
    const requests = serve(
      [detail('Первая версия.', '1111111111111111')],
      [answer.promise, Response.json({ prompt: detail('Вторая версия. И ещё.', '3333333333333333') })],
    );
    const editorDraftStore = createEditorDraftStore();
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />, {
      editorDraftStore,
    });
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Вторая версия.' } });
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(requests.some((request) => request.method === 'PUT')).toBe(true));

    fireEvent.change(textField(), { target: { value: 'Вторая версия. И ещё.' } });
    await act(async () => answer.resolve(Response.json({ prompt: detail('Вторая версия.', '2222222222222222') })));
    await waitFor(() => expect(button('Сохранить').disabled).toBe(false));

    expect(textField().value).toBe('Вторая версия. И ещё.');
    expect(editorDraftStore.read('library-prompt', PROMPT_ID)?.values).toEqual({
      baseRevision: '2222222222222222',
      keepWorldNotes: false,
      name: 'Ведущий',
      text: 'Вторая версия. И ещё.',
    });
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(requests.filter((request) => request.method === 'PUT')).toHaveLength(2));
    expect(requests.filter((request) => request.method === 'PUT')[1]?.body).toMatchObject({
      expectedRevision: '2222222222222222',
      text: 'Вторая версия. И ещё.',
    });
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    expect(editorDraftStore.read('library-prompt', PROMPT_ID)).toBeNull();
  });

  it('keeps text typed during a save, with the new revision, when the editor is left before the answer', async () => {
    const answer = createDeferred<Response>();
    const requests = serve([detail('Первая версия.', '1111111111111111')], [answer.promise]);
    const editorDraftStore = createEditorDraftStore();
    const view = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />,
      { editorDraftStore },
    );
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Вторая версия.' } });
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(requests.some((request) => request.method === 'PUT')).toBe(true));
    fireEvent.change(textField(), { target: { value: 'Вторая версия. И ещё.' } });
    view.unmount();

    answer.resolve(Response.json({ prompt: detail('Вторая версия.', '2222222222222222') }));

    await waitFor(() =>
      expect(editorDraftStore.read('library-prompt', PROMPT_ID)?.values).toEqual({
        baseRevision: '2222222222222222',
        keepWorldNotes: false,
        name: 'Ведущий',
        text: 'Вторая версия. И ещё.',
      }),
    );
  });

  it('takes the whole library version, dropping what was typed after the conflict, and saves over its revision', async () => {
    const requests = serve(
      [detail('Первая версия.', '1111111111111111'), detail('Версия из чата.', '3333333333333333')],
      [
        Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 }),
        Response.json({ prompt: detail('Новая правка.', '4444444444444444') }),
      ],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    fireEvent.click(button('Сохранить'));
    const take = await screen.findByRole('button', { name: 'Взять версию из библиотеки' });
    fireEvent.change(nameField(), { target: { value: 'Другое имя' } });

    fireEvent.click(take);

    await waitFor(() => expect(textField().value).toBe('Версия из чата.'));
    expect(nameField().value).toBe('Ведущий');
    expect(screen.queryByRole('button', { name: 'Перезаписать' })).toBeNull();
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    fireEvent.change(textField(), { target: { value: 'Новая правка.' } });
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(requests.filter((request) => request.method === 'PUT')).toHaveLength(2));
    expect(requests.filter((request) => request.method === 'PUT')[1]?.body).toMatchObject({
      expectedRevision: '3333333333333333',
    });
  });

  it('keeps the revision of a name that only gained a space when a newer version arrives', async () => {
    const renamed = { ...detail('Первая версия.', '3333333333333333'), name: 'Рассказчик' };
    const requests = serve(
      [detail('Первая версия.', '1111111111111111'), renamed],
      [Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 })],
    );
    const { queryClient } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />,
    );
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(nameField(), { target: { value: 'Ведущий ' } });

    await act(() => queryClient.refetchQueries({ queryKey: libraryPromptDetailQueryKey(PROMPT_ID) }));
    await waitFor(() => expect(button('Сохранить').disabled).toBe(false));
    fireEvent.click(button('Сохранить'));

    expect(await screen.findByRole('button', { name: 'Перезаписать' })).toBeTruthy();
    expect(requests.find((request) => request.method === 'PUT')?.body).toMatchObject({
      expectedRevision: '1111111111111111',
    });
  });

  it('names a blank text on its field and sends nothing', async () => {
    const requests = serve([detail('Первая версия.', '1111111111111111')], []);
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: ' \n' } });

    fireEvent.click(button('Сохранить'));

    expect((await screen.findByRole('alert')).textContent).toBe('Заполните поле');
    expect(textField().getAttribute('aria-invalid')).toBe('true');
    expect(requests.every((request) => request.method === 'GET')).toBe(true);
  });

  function worldNotesBox(): HTMLInputElement {
    return screen.getByLabelText<HTMLInputElement>('Вести заметки мира');
  }

  it('shows that a built-in prompt keeps world notes, without letting anyone change it', async () => {
    serve([detail('Встроенный текст.', '1111111111111111', true)], []);
    await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId="builtin-game-master-by-image" />,
    );

    await waitFor(() => expect(textField().value).toBe('Встроенный текст.'));

    expect(worldNotesBox().checked).toBe(true);
    expect(worldNotesBox().disabled).toBe(true);
  });

  it('unticks the world notes on cancel and saves them once ticked', async () => {
    const saved = { ...detail('Первая версия.', '2222222222222222'), keepWorldNotes: true };
    const requests = serve([detail('Первая версия.', '1111111111111111')], [Response.json({ prompt: saved })]);
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));

    fireEvent.click(worldNotesBox());
    fireEvent.click(button('Отменить'));
    expect(worldNotesBox().checked).toBe(false);

    fireEvent.click(worldNotesBox());
    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    expect(requests.find((request) => request.method === 'PUT')?.body).toMatchObject({ keepWorldNotes: true });
    expect(worldNotesBox().checked).toBe(true);
  });

  it('puts the world notes of the library version back when it is taken after a conflict', async () => {
    serve(
      [detail('Первая версия.', '1111111111111111'), detail('Версия из чата.', '3333333333333333')],
      [Response.json({ code: 'library_prompt_conflict', message: 'conflict' }, { status: 409 })],
    );
    await renderWithProviders(<LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />);
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.click(worldNotesBox());
    fireEvent.click(button('Сохранить'));

    fireEvent.click(await screen.findByRole('button', { name: 'Взять версию из библиотеки' }));

    await waitFor(() => expect(textField().value).toBe('Версия из чата.'));
    expect(worldNotesBox().checked).toBe(false);
  });

  it('keeps no draft of a deleted prompt that had unsaved edits', async () => {
    serve([detail('Первая версия.', '1111111111111111')], [new Response(null, { status: 204 })]);
    const { editorDraftStore, router } = await renderWithProviders(
      <LibraryPromptEditorScreen chatStarter={idleStarter()} promptId={PROMPT_ID} />,
    );
    await waitFor(() => expect(textField().value).toBe('Первая версия.'));
    fireEvent.change(textField(), { target: { value: 'Моя правка.' } });
    expect(editorDraftStore.read('library-prompt', PROMPT_ID)).not.toBeNull();

    fireEvent.click(button('Удалить'));
    fireEvent.click(button('Да, удалить'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts'));
    expect(editorDraftStore.read('library-prompt', PROMPT_ID)).toBeNull();
  });
});
