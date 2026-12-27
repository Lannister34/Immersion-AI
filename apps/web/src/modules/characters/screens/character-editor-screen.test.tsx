import type { CharacterDetailDto, SaveCharacterCommand } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';
import type { GenerateCharacterDraftResponse } from '@immersion/contracts/generation';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore, type EditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { offeredVariables } from '../../../test-support/offered-variables';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubObjectUrls } from '../../../test-support/stub-object-urls';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { CharacterEditorScreen } from './character-editor-screen';

const RESTORED_NOTICE = 'Восстановлен несохранённый черновик.';
const PENDING_AVATAR_HINT = 'Аватар загрузится вместе с карточкой.';

const CREATED_CHARACTER: CharacterDetailDto = {
  avatarUrl: null,
  createdAt: '2026-11-13T09:00:00.000Z',
  description: '',
  exampleDialogue: '',
  firstMessage: '',
  id: 'shkiper.json',
  name: 'Шкипер',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: [],
  updatedAt: '2026-11-13T09:00:00.000Z',
};

interface CharacterServer {
  avatarUploads: number;
  creates: number;
}

function serveCharacters(): CharacterServer {
  const server: CharacterServer = { avatarUploads: 0, creates: 0 };
  stubFetch().mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/characters') && method === 'POST') {
      server.creates += 1;
      return Promise.resolve(Response.json({ character: CREATED_CHARACTER }));
    }
    if (url.endsWith('/api/characters/shkiper.json/avatar') && method === 'PUT') {
      server.avatarUploads += 1;
      return Promise.resolve(Response.json({ character: { ...CREATED_CHARACTER, avatarUrl: '/avatars/shkiper.png' } }));
    }
    return new Promise<Response>(() => {});
  });
  stubObjectUrls();
  return server;
}

async function openNewCharacter(editorDraftStore: EditorDraftStore) {
  return renderWithProviders(<CharacterEditorScreen characterId={null} />, {
    editorDraftStore,
    queryClient: createTestQueryClient(),
  });
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  return screen.getByLabelText(label);
}

function type(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

const PNG_FILE = new File([new Uint8Array([137, 80, 78, 71])], 'shkiper.png', { type: 'image/png' });

function pickAvatar(container: HTMLElement, file = PNG_FILE) {
  const input = container.querySelector('input[type="file"]');
  if (!input) throw new Error('The avatar file input is missing.');
  fireEvent.change(input, { target: { files: [file] } });
}

describe('CharacterEditorScreen drafts', () => {
  it('brings back the name, the generation concept and the picked avatar of a new character', async () => {
    serveCharacters();
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер с севера');
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    expect(screen.getByText(PENDING_AVATAR_HINT)).toBeDefined();
    first.unmount();

    await openNewCharacter(store);

    expect(field('Концепт для генерации').value).toBe('угрюмый шкипер с севера');
    expect(field('Имя *').value).toBe('Шкипер');
    expect(screen.getByText(PENDING_AVATAR_HINT)).toBeDefined();
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('refuses an avatar of another format or over the size limit where it is picked, until a good one is', async () => {
    serveCharacters();
    const { container } = await openNewCharacter(createEditorDraftStore());

    pickAvatar(container, new File(['GIF89a'], 'shkiper.gif', { type: 'image/gif' }));
    expect(screen.getByText('Поддерживаются только PNG, JPEG и WebP.')).toBeDefined();

    pickAvatar(container, new File([new Uint8Array(IMAGE_UPLOAD_MAX_BYTES + 1)], 'big.png', { type: 'image/png' }));
    expect(screen.getByText(`Файл больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`)).toBeDefined();
    expect(screen.queryByText(PENDING_AVATAR_HINT)).toBeNull();

    pickAvatar(container);
    expect(screen.queryByText(`Файл больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`)).toBeNull();
    expect(screen.getByText(PENDING_AVATAR_HINT)).toBeDefined();
  });

  it('keeps a draft that holds only the generation concept', async () => {
    serveCharacters();
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер с севера');
    first.unmount();

    await openNewCharacter(store);

    expect(field('Концепт для генерации').value).toBe('угрюмый шкипер с севера');
  });

  it('discards the concept, the fields and the picked avatar together', async () => {
    serveCharacters();
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер с севера');
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    first.unmount();
    await openNewCharacter(store);

    fireEvent.click(screen.getByRole('button', { name: 'Отбросить черновик' }));

    expect(field('Концепт для генерации').value).toBe('');
    expect(field('Имя *').value).toBe('');
    expect(screen.queryByText(PENDING_AVATAR_HINT)).toBeNull();
    expect(store.read('character', null)).toBeNull();
  });

  it('starts the next new character empty once this one is created with its avatar', async () => {
    const server = serveCharacters();
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер с севера');
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);

    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(server.avatarUploads).toBe(1));
    await waitFor(() => expect(store.read('character', null)).toBeNull());
    await waitFor(() => expect(first.router.state.location.pathname).toBe('/characters'));
    expect(store.read('character', CREATED_CHARACTER.id)).toBeNull();
    first.unmount();
    await openNewCharacter(store);
    expect(field('Имя *').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
    expect(server.creates).toBe(1);
  });
});

describe('CharacterEditorScreen refused save', () => {
  it('names the malformed field and keeps what was typed', async () => {
    const message = 'Ошибка в поле «Первая фраза» карточки персонажа: блок {{#if …}} не закрыт — добавьте {{/if}}.';
    stubFetch().mockImplementation((_input, init) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ code: 'invalid_prompt_template', message }, { status: 422 }))
        : new Promise<Response>(() => {}),
    );
    const store = createEditorDraftStore();
    await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    type('Первая фраза', 'Эй, {{#if user}}на борту!');

    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    expect(await screen.findByText(message)).toBeDefined();
    expect(field('Первая фраза').value).toBe('Эй, {{#if user}}на борту!');
    expect(store.read('character', null)).not.toBeNull();
  });
});

describe('CharacterEditorScreen chat start', () => {
  function refuseChatStart(readEntity: () => Response): unknown[] {
    const commands: unknown[] = [];
    stubFetch().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/api/chats') && init?.method === 'POST') {
        commands.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          Response.json({ code: 'character_not_found', message: 'Персонаж не найден.' }, { status: 404 }),
        );
      }
      if (url.endsWith(`/api/characters/${CREATED_CHARACTER.id}`)) return Promise.resolve(readEntity());
      return new Promise<Response>(() => {});
    });
    return commands;
  }

  it('shows why the chat did not start and offers the button again', async () => {
    const commands = refuseChatStart(() => Response.json({ character: CREATED_CHARACTER }));
    await renderWithProviders(<CharacterEditorScreen characterId={CREATED_CHARACTER.id} />);
    await screen.findByRole('heading', { level: 1, name: 'Шкипер' });
    const start = screen.getByTitle<HTMLButtonElement>('Создать новый чат с этим персонажем');

    fireEvent.click(start);

    expect((await screen.findByRole('alert')).textContent).toBe('Персонаж не найден.');
    expect(start.disabled).toBe(false);
    expect(commands).toEqual([{ characterId: CREATED_CHARACTER.id }]);
  });

  it('shows a failed start even when the character itself could not be loaded', async () => {
    refuseChatStart(() =>
      Response.json({ code: 'character_not_found', message: 'Персонаж не найден.' }, { status: 404 }),
    );
    await renderWithProviders(<CharacterEditorScreen characterId={CREATED_CHARACTER.id} />);
    await screen.findByRole('heading', { level: 2, name: 'Не удалось загрузить карточку' });

    fireEvent.click(screen.getByTitle('Создать новый чат с этим персонажем'));

    expect((await screen.findByRole('alert')).textContent).toBe('Персонаж не найден.');
  });
});

describe('CharacterEditorScreen delete', () => {
  it('stays open and says why when the delete is refused', async () => {
    const refusal = { code: 'storage_file_busy', message: 'Карточка занята другой программой.' };
    stubFetch().mockImplementation((input, init) => {
      if (!String(input).endsWith(`/api/characters/${CREATED_CHARACTER.id}`)) return new Promise<Response>(() => {});
      return Promise.resolve(
        init?.method === 'DELETE'
          ? Response.json(refusal, { status: 503 })
          : Response.json({ character: CREATED_CHARACTER }),
      );
    });
    await renderWithProviders(<CharacterEditorScreen characterId={CREATED_CHARACTER.id} />);
    await screen.findByRole('heading', { level: 1, name: 'Шкипер' });

    fireEvent.click(screen.getByRole('button', { name: /Удалить/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe(refusal.message);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Да, удалить' }).disabled).toBe(false);
    expect(field('Имя *').value).toBe('Шкипер');
  });
});

describe('CharacterEditorScreen template variables', () => {
  it('offers each field the variables that expand in it, and never the one the field fills', async () => {
    serveCharacters();
    await openNewCharacter(createEditorDraftStore());

    const all = TEMPLATE_VARIABLE_ALIASES.map((alias) => `{{${alias}}}`);
    expect(offeredVariables(field('Примеры диалогов'))).toEqual(all.filter((name) => name !== '{{mesExample}}'));
    expect(offeredVariables(field('Сцена'))).toEqual(all.filter((name) => name !== '{{scenario}}'));
    expect(offeredVariables(field('Первая фраза'))).toEqual(all);
    expect(offeredVariables(field('System Prompt (опционально)'))).toEqual(all);
  });
});

const SHKIPER_ID = 'shkiper.json';
const SHKIPER_URL = `/api/characters/${SHKIPER_ID}`;
const FAILED_AVATAR_NOTICE = /Карточка создана, но аватар не загрузился/;

const SAVED_CHARACTER: CharacterDetailDto = {
  ...CREATED_CHARACTER,
  description: 'Угрюмый моряк.',
  personality: 'Молчалив.',
  tags: ['море'],
};

const READY_FOR_GENERATION = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'unknown',
};

interface EditorServer {
  avatarRefusal: string | null;
  avatarUploads: number;
  creates: number;
  pendingAvatar: (() => void) | null;
  pendingDraft: ((draft: GenerateCharacterDraftResponse) => void) | null;
  pendingField: ((value: string) => void) | null;
  pendingSave: (() => void) | null;
  saved: CharacterDetailDto;
  saves: SaveCharacterCommand[];
}

interface EditorServerOptions {
  avatarRefusal?: string;
  holdAvatars?: boolean;
  holdSaves?: boolean;
  saved?: CharacterDetailDto;
}

function serveEditor({
  avatarRefusal,
  holdAvatars = false,
  holdSaves = false,
  saved = SAVED_CHARACTER,
}: EditorServerOptions = {}): EditorServer {
  const server: EditorServer = {
    avatarRefusal: avatarRefusal ?? null,
    avatarUploads: 0,
    creates: 0,
    pendingAvatar: null,
    pendingDraft: null,
    pendingField: null,
    pendingSave: null,
    saved,
    saves: [],
  };
  stubFetch().mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/generation/readiness')) return Promise.resolve(Response.json(READY_FOR_GENERATION));
    if (url.endsWith('/api/generation/character-field')) {
      return new Promise<Response>((resolve) => {
        server.pendingField = (value) => resolve(Response.json({ value }));
      });
    }
    if (url.endsWith('/api/generation/character')) {
      return new Promise<Response>((resolve) => {
        server.pendingDraft = (draft) => resolve(Response.json(draft));
      });
    }
    if (url.endsWith(`${SHKIPER_URL}/avatar`) && method === 'PUT') {
      server.avatarUploads += 1;
      const respond = () => {
        if (server.avatarRefusal !== null) {
          const refusal = { code: 'character_avatar_invalid', message: server.avatarRefusal };
          return Response.json(refusal, { status: 422 });
        }
        server.saved = { ...server.saved, avatarUrl: `${SHKIPER_URL}/avatar?v=2` };
        return Response.json({ character: server.saved });
      };
      if (!holdAvatars) return Promise.resolve(respond());
      return new Promise<Response>((resolve) => {
        server.pendingAvatar = () => resolve(respond());
      });
    }
    if (url.endsWith(SHKIPER_URL) && method === 'GET') {
      return Promise.resolve(Response.json({ character: server.saved }));
    }
    const isCreate = url.endsWith('/api/characters') && method === 'POST';
    if ((isCreate || (url.endsWith(SHKIPER_URL) && method === 'PUT')) && typeof init?.body === 'string') {
      const command = JSON.parse(init.body) as SaveCharacterCommand;
      server.saves.push(command);
      if (isCreate) server.creates += 1;
      const respond = () => {
        server.saved = { ...server.saved, ...command, updatedAt: '2026-11-15T09:00:00.000Z' };
        return Response.json({ character: server.saved });
      };
      if (!holdSaves) return Promise.resolve(respond());
      return new Promise<Response>((resolve) => {
        server.pendingSave = () => resolve(respond());
      });
    }
    return new Promise<Response>(() => {});
  });
  stubObjectUrls();
  return server;
}

async function openShkiper(editorDraftStore: EditorDraftStore, queryClient: QueryClient = createTestQueryClient()) {
  const view = await renderWithProviders(<CharacterEditorScreen characterId={SHKIPER_ID} />, {
    editorDraftStore,
    queryClient,
  });
  await screen.findByLabelText('Имя *');
  return view;
}

function button(name: string | RegExp): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

async function answerSave(server: EditorServer) {
  await waitFor(() => expect(server.pendingSave).not.toBeNull());
  await act(async () => server.pendingSave?.());
}

describe('CharacterEditorScreen form', () => {
  it('is clean and offers a chat after a save that reformats what was typed', async () => {
    const server = serveEditor();
    const store = createEditorDraftStore();
    await openShkiper(store);
    type('Имя *', '  Шкипер II ');
    type('Теги', 'море,нуар');
    expect(button(/Начать чат/).disabled).toBe(true);

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(field('Теги').value).toBe('море, нуар'));
    expect(field('Имя *').value).toBe('Шкипер II');
    expect(server.saves).toEqual([
      {
        description: 'Угрюмый моряк.',
        exampleDialogue: '',
        firstMessage: '',
        name: 'Шкипер II',
        personality: 'Молчалив.',
        scenario: '',
        systemPrompt: '',
        tags: ['море', 'нуар'],
      },
    ]);
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    expect(button('Сохранить').disabled).toBe(true);
    expect(store.read('character', SHKIPER_ID)).toBeNull();
  });

  it('keeps what is typed while a save is in flight as unsaved text', async () => {
    const server = serveEditor({ holdSaves: true });
    const store = createEditorDraftStore();
    await openShkiper(store);
    type('Описание', 'Седой моряк.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());

    type('Описание', 'Седой моряк с трубкой.');
    type('Личность', 'Ворчлив.');
    await answerSave(server);

    await waitFor(() => expect(button('Сохранить').disabled).toBe(false));
    expect(server.saves[0]).toMatchObject({ description: 'Седой моряк.', personality: 'Молчалив.' });
    expect(field('Описание').value).toBe('Седой моряк с трубкой.');
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(button(/Начать чат/).disabled).toBe(true);
  });

  it('keeps the text and the concept typed during a save when the editor is left before the answer', async () => {
    const server = serveEditor({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openShkiper(store);
    type('Описание', 'Седой моряк.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Личность', 'Ворчлив.');
    type('Концепт для генерации', 'с деревянной ногой');
    first.unmount();

    await answerSave(server);
    await waitFor(() => expect(store.read('character', SHKIPER_ID)?.baseVersion).toBe('2026-11-15T09:00:00.000Z'));
    await openShkiper(store);

    expect(field('Описание').value).toBe('Седой моряк.');
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(field('Концепт для генерации').value).toBe('с деревянной ногой');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    expect(button('Сохранить').disabled).toBe(false);
  });

  it('keeps the concept of a saved card after a save, as a draft that needs no saving', async () => {
    const server = serveEditor();
    const store = createEditorDraftStore();
    const first = await openShkiper(store);
    type('Концепт для генерации', 'с деревянной ногой');
    type('Описание', 'Седой моряк.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    first.unmount();

    await openShkiper(store);

    expect(field('Концепт для генерации').value).toBe('с деревянной ногой');
    expect(field('Описание').value).toBe('Седой моряк.');
    expect(button('Сохранить').disabled).toBe(true);
  });

  it('keeps unsaved edits when the card is read again', async () => {
    const server = serveEditor();
    const { queryClient } = await openShkiper(createEditorDraftStore());
    type('Личность', '');
    server.saved = { ...SAVED_CHARACTER, description: 'Боцман.', personality: 'Весел.' };

    await act(() => queryClient.refetchQueries({ queryKey: characterDetailQueryKey(SHKIPER_ID) }));

    await waitFor(() => expect(field('Описание').value).toBe('Боцман.'));
    expect(field('Личность').value).toBe('');
    expect(button('Сохранить').disabled).toBe(false);
  });

  it('offers to save a restored draft, and discarding it returns to the saved card', async () => {
    serveEditor();
    const store = createEditorDraftStore();
    const first = await openShkiper(store);
    type('Личность', '');
    type('Концепт для генерации', 'с деревянной ногой');
    first.unmount();
    await openShkiper(store);
    expect(field('Личность').value).toBe('');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    expect(button('Сохранить').disabled).toBe(false);

    fireEvent.click(button('Отбросить черновик'));

    await waitFor(() => expect(field('Личность').value).toBe('Молчалив.'));
    expect(field('Концепт для генерации').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
    expect(store.read('character', SHKIPER_ID)).toBeNull();
  });

  it('cancel returns the fields to the saved card and leaves the concept', async () => {
    serveEditor();
    const store = createEditorDraftStore();
    const first = await openShkiper(store);
    type('Описание', 'Седой моряк.');
    type('Концепт для генерации', 'с деревянной ногой');

    fireEvent.click(button('Отменить'));

    await waitFor(() => expect(field('Описание').value).toBe('Угрюмый моряк.'));
    first.unmount();
    await openShkiper(store);
    expect(field('Описание').value).toBe('Угрюмый моряк.');
    expect(field('Концепт для генерации').value).toBe('с деревянной ногой');
  });

  it('names a blank name, a description over the limit and a long tag on their fields without a request', async () => {
    const server = serveEditor({ saved: { ...SAVED_CHARACTER, description: 'ж'.repeat(20_001) } });
    await openShkiper(createEditorDraftStore());
    type('Имя *', ' ');
    type('Теги', 'ё'.repeat(61));

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(field('Имя *').getAttribute('aria-invalid')).toBe('true'));
    const errorOf = (label: string) =>
      document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent;
    expect(errorOf('Имя *')).toBe('Заполните поле');
    expect(errorOf('Описание')).toBe('Не длиннее 20000 символов');
    expect(errorOf('Теги')).toBe('Не длиннее 60 символов');
    expect(field('Описание').value).toHaveLength(20_001);
    expect(server.saves).toEqual([]);
  });

  it('saves other edits over a stored malformed first message', async () => {
    const server = serveEditor({ saved: { ...SAVED_CHARACTER, firstMessage: 'Эй!{{/if}}' } });
    await openShkiper(createEditorDraftStore());
    type('Личность', 'Ворчлив.');

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]).toMatchObject({ firstMessage: 'Эй!{{/if}}', personality: 'Ворчлив.' });
  });

  it('offers no fields until the card is loaded, and says that the API may be stopped when it is not', async () => {
    stubFetch().mockImplementation((input) =>
      String(input).endsWith(SHKIPER_URL)
        ? Promise.resolve(new Response(null, { status: 500 }))
        : new Promise<Response>(() => {}),
    );
    await renderWithProviders(<CharacterEditorScreen characterId={SHKIPER_ID} />);
    expect(screen.getByRole('heading', { name: 'Загрузка…' })).toBeDefined();
    expect(screen.queryByLabelText('Имя *')).toBeNull();

    expect(await screen.findByText(/Возможно, API остановлен/)).toBeDefined();
    expect(document.body.textContent).not.toMatch(/rewrite/i);
  });
});

describe('CharacterEditorScreen generation', () => {
  it('fills the card from the concept, offers to save it and runs one generation at a time', async () => {
    const server = serveEditor();
    await openShkiper(createEditorDraftStore());
    type('Концепт для генерации', 'с деревянной ногой');
    await waitFor(() => expect(button(/Сгенерировать по концепту/).disabled).toBe(false));

    fireEvent.click(button(/Сгенерировать по концепту/));

    await waitFor(() => expect(server.pendingDraft).not.toBeNull());
    expect(screen.getByTitle<HTMLButtonElement>('Сгенерировать описание по текущей карточке').disabled).toBe(true);
    await act(async () =>
      server.pendingDraft?.({
        description: 'Старый моряк.',
        exampleDialogue: 'Хм.',
        firstMessage: 'Эй!',
        name: 'Сильвер',
        personality: 'Хитёр.',
        scenario: 'Таверна.',
        tags: ['море', 'пираты'],
      }),
    );
    await waitFor(() => expect(field('Имя *').value).toBe('Сильвер'));
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]).toEqual({
      description: 'Старый моряк.',
      exampleDialogue: 'Хм.',
      firstMessage: 'Эй!',
      name: 'Сильвер',
      personality: 'Хитёр.',
      scenario: 'Таверна.',
      systemPrompt: '',
      tags: ['море', 'пираты'],
    });
  });

  it('keeps a generated field that lands while a save is still running', async () => {
    const server = serveEditor({ holdSaves: true });
    await openShkiper(createEditorDraftStore());
    type('Описание', 'Седой моряк.');
    await waitFor(() =>
      expect(screen.getByTitle<HTMLButtonElement>('Сгенерировать личность по текущей карточке').disabled).toBe(false),
    );
    fireEvent.click(screen.getByTitle('Сгенерировать личность по текущей карточке'));
    await waitFor(() => expect(server.pendingField).not.toBeNull());

    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    await act(async () => server.pendingField?.('Ворчлив.'));
    await waitFor(() => expect(field('Личность').value).toBe('Ворчлив.'));
    await answerSave(server);

    await waitFor(() => expect(button('Сохранить').disabled).toBe(false));
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(field('Описание').value).toBe('Седой моряк.');
  });
});

describe('CharacterEditorScreen create with an avatar', () => {
  it('opens the created card with the picture still selected when only the avatar failed', async () => {
    const server = serveEditor({ avatarRefusal: 'Файл изображения повреждён.' });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер');
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);

    fireEvent.click(button('Создать'));

    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    expect(screen.queryByText('Не удалось сохранить персонажа.')).toBeNull();
    expect(store.read('character', null)).toBeNull();
    first.unmount();
    await openShkiper(store);
    expect(screen.getByRole('alert').textContent).toMatch(FAILED_AVATAR_NOTICE);
    expect(screen.getByText('Файл изображения повреждён.')).toBeDefined();
    expect(screen.queryByRole('status')).toBeNull();
    expect(field('Концепт для генерации').value).toBe('');
    expect(button(/Начать чат/).disabled).toBe(false);

    server.avatarRefusal = null;
    fireEvent.click(button('Загрузить ещё раз'));

    await waitFor(() => expect(server.avatarUploads).toBe(2));
    expect(await screen.findByRole('button', { name: 'Удалить аватар' })).toBeDefined();
    await waitFor(() => expect(store.read('character-avatar', SHKIPER_ID)).toBeNull());
    expect(screen.queryByText(FAILED_AVATAR_NOTICE)).toBeNull();
    expect(server.creates).toBe(1);
  });

  it('keeps the failed picture beside what was typed during the create, also when that text is discarded', async () => {
    const server = serveEditor({ avatarRefusal: 'Файл изображения повреждён.', holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Личность', 'Ворчлив.');
    await answerSave(server);
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    first.unmount();
    const created = await openShkiper(store);
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();

    fireEvent.click(button('Отбросить черновик'));

    await waitFor(() => expect(field('Личность').value).toBe(''));
    expect(screen.queryByRole('status')).toBeNull();
    created.unmount();
    await openShkiper(store);
    expect(field('Личность').value).toBe('');
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(button('Загрузить ещё раз')).toBeDefined();
  });

  it.each([
    'Личность',
    'Концепт для генерации',
  ])('announces no restored draft when «%s» is typed on a card that holds only the failed avatar', async (label) => {
    serveEditor({ avatarRefusal: 'Файл изображения повреждён.' });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    first.unmount();
    const created = await openShkiper(store);

    type(label, 'Ворчлив.');

    expect(field(label).value).toBe('Ворчлив.');
    expect(screen.queryByRole('status')).toBeNull();
    created.unmount();
    await openShkiper(store);
    expect(field(label).value).toBe('Ворчлив.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();
  });

  it('closes the restored-draft notice for good when cancel leaves only the failed avatar', async () => {
    const server = serveEditor({ avatarRefusal: 'Файл изображения повреждён.', holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Личность', 'Ворчлив.');
    await answerSave(server);
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    first.unmount();
    const created = await openShkiper(store);
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);

    fireEvent.click(button('Отменить'));

    await waitFor(() => expect(field('Личность').value).toBe(''));
    expect(screen.queryByRole('status')).toBeNull();
    type('Описание', 'Седой моряк.');
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(button('Отменить'));
    await waitFor(() => expect(field('Описание').value).toBe(''));
    created.unmount();
    await openShkiper(store);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(button('Загрузить ещё раз')).toBeDefined();
  });

  it('stops asking for the failed avatar once it is dropped', async () => {
    const server = serveEditor({ avatarRefusal: 'Файл изображения повреждён.' });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    first.unmount();
    await openShkiper(store);

    fireEvent.click(button('Загрузить ещё раз'));
    await waitFor(() => expect(server.avatarUploads).toBe(2));
    await waitFor(() => expect(button('Убрать').disabled).toBe(false));
    expect(screen.getByText('Файл изображения повреждён.')).toBeDefined();
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();

    fireEvent.click(button('Убрать'));

    await waitFor(() => expect(screen.queryByText('Файл изображения повреждён.')).toBeNull());
    expect(screen.queryByText(FAILED_AVATAR_NOTICE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Загрузить ещё раз' })).toBeNull();
    expect(store.read('character-avatar', SHKIPER_ID)).toBeNull();
  });

  it('tells of the failed avatar on the created card even when a later visit typed another new character', async () => {
    const server = serveEditor({ avatarRefusal: 'Файл изображения повреждён.', holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    first.unmount();
    const second = await openNewCharacter(store);
    type('Имя *', 'Боцман');
    second.unmount();

    await answerSave(server);

    await waitFor(() => expect(store.read('character-avatar', SHKIPER_ID)).not.toBeNull());
    const later = await openNewCharacter(store);
    expect(field('Имя *').value).toBe('Боцман');
    later.unmount();
    await openShkiper(store);
    expect(screen.getByRole('alert').textContent).toMatch(FAILED_AVATAR_NOTICE);
  });

  it('opens the created card with the text and the concept typed after the click', async () => {
    const server = serveEditor({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Концепт для генерации', 'угрюмый шкипер');
    type('Имя *', ' Шкипер ');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Личность', 'Ворчлив.');
    type('Концепт для генерации', 'угрюмый шкипер с трубкой');
    await answerSave(server);
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/characters/${SHKIPER_ID}`));
    expect(button('Создать').disabled).toBe(true);
    expect(button('Загрузить аватар').disabled).toBe(true);
    first.unmount();

    const created = await openShkiper(store);

    expect(server.avatarUploads).toBe(1);
    expect(field('Имя *').value).toBe('Шкипер');
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(field('Концепт для генерации').value).toBe('угрюмый шкипер с трубкой');
    expect(button('Сохранить').disabled).toBe(false);
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    expect(screen.queryByText(FAILED_AVATAR_NOTICE)).toBeNull();
    created.unmount();
    await openNewCharacter(store);
    expect(field('Имя *').value).toBe('');
    expect(screen.queryByText(PENDING_AVATAR_HINT)).toBeNull();
  });

  it('creates no card and keeps the picture when the create itself is refused', async () => {
    stubFetch().mockImplementation((_input, init) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ code: 'storage_file_busy', message: 'Папка занята.' }, { status: 503 }))
        : new Promise<Response>(() => {}),
    );
    stubObjectUrls();
    const { container, router } = await openNewCharacter(createEditorDraftStore());
    type('Имя *', 'Шкипер');
    pickAvatar(container);

    fireEvent.click(button('Создать'));

    expect(await screen.findByText('Папка занята.')).toBeDefined();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText(PENDING_AVATAR_HINT)).toBeDefined();
    expect(button('Создать').disabled).toBe(false);
  });
});

describe('CharacterEditorScreen while the avatar of a created card uploads', () => {
  const REFUSAL = 'Файл изображения повреждён.';

  async function createAndLeaveDuringUpload(avatarRefusal?: string) {
    const server = serveEditor({
      holdAvatars: true,
      saved: CREATED_CHARACTER,
      ...(avatarRefusal === undefined ? {} : { avatarRefusal }),
    });
    const store = createEditorDraftStore();
    const first = await openNewCharacter(store);
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingAvatar).not.toBeNull());
    return { answerUpload: () => act(async () => server.pendingAvatar?.()), first, server, store };
  }

  it('keeps what was saved on the created card when the upload then fails', async () => {
    const { answerUpload, first, server, store } = await createAndLeaveDuringUpload(REFUSAL);
    first.unmount();
    await openShkiper(store, first.queryClient);
    type('Личность', 'Ворчлив.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));

    await answerUpload();

    expect(await screen.findByText(REFUSAL)).toBeDefined();
    expect(field('Личность').value).toBe('Ворчлив.');
    type('Описание', 'Седой моряк.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.saves).toHaveLength(3));
    expect(server.saves[2]).toMatchObject({ description: 'Седой моряк.', personality: 'Ворчлив.' });
  });

  it.each([
    { avatarRefusal: undefined, outcome: 'succeeds' },
    { avatarRefusal: REFUSAL, outcome: 'fails' },
  ])('leaves the user where they went when the upload $outcome', async ({ avatarRefusal }) => {
    const { answerUpload, first } = await createAndLeaveDuringUpload(avatarRefusal);
    first.unmount();

    await answerUpload();

    await waitFor(() => expect(first.queryClient.isMutating()).toBe(0));
    expect(first.router.state.location.pathname).toBe('/');
  });

  it('keeps text typed on the created card and left there, and the picture beside it', async () => {
    const { answerUpload, first, store } = await createAndLeaveDuringUpload(REFUSAL);
    first.unmount();
    const created = await openShkiper(store, first.queryClient);
    type('Личность', 'Ворчлив.');
    type('Концепт для генерации', 'с трубкой');
    created.unmount();

    await answerUpload();
    await openShkiper(store, first.queryClient);

    expect(await screen.findByText(REFUSAL)).toBeDefined();
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(field('Концепт для генерации').value).toBe('с трубкой');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it.each([
    '',
    'Ворчлив.',
  ])('tells an open created card that holds «%s» of the failure and keeps the picture', async (typed) => {
    const { answerUpload, first, store } = await createAndLeaveDuringUpload(REFUSAL);
    first.unmount();
    const created = await openShkiper(store, first.queryClient);
    if (typed) type('Личность', typed);
    expect(screen.queryByText(FAILED_AVATAR_NOTICE)).toBeNull();

    await answerUpload();

    expect(await screen.findByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(screen.getByText(REFUSAL)).toBeDefined();
    expect(field('Личность').value).toBe(typed);
    type('Описание', 'Седой моряк.');
    created.unmount();
    await openShkiper(store, first.queryClient);
    expect(field('Личность').value).toBe(typed);
    expect(field('Описание').value).toBe('Седой моряк.');
    expect(screen.getByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(button('Загрузить ещё раз').disabled).toBe(false);
  });

  it('keeps text typed on the new-character screen after the card was stored', async () => {
    const { answerUpload, first, store } = await createAndLeaveDuringUpload(REFUSAL);
    type('Личность', 'Ворчлив.');
    first.unmount();
    const created = await openShkiper(store, first.queryClient);
    expect(field('Личность').value).toBe('Ворчлив.');
    created.unmount();

    await answerUpload();
    await openShkiper(store, first.queryClient);

    expect(field('Личность').value).toBe('Ворчлив.');
    expect(await screen.findByText(FAILED_AVATAR_NOTICE)).toBeDefined();
    expect(store.read('character', null)).toBeNull();
  });

  it('allows no second upload on the created card and shows the avatar once it is there', async () => {
    const { answerUpload, first, server, store } = await createAndLeaveDuringUpload();
    first.unmount();
    const { container } = await openShkiper(store, first.queryClient);
    type('Личность', 'Ворчлив.');

    pickAvatar(container);

    expect(button('Загрузить аватар').disabled).toBe(true);
    await answerUpload();
    await waitFor(() => expect(button('Удалить аватар').disabled).toBe(false));
    expect(server.avatarUploads).toBe(1);
    expect(screen.queryByText(FAILED_AVATAR_NOTICE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Убрать' })).toBeNull();
    expect(field('Личность').value).toBe('Ворчлив.');
    expect(store.read('character-avatar', SHKIPER_ID)).toBeNull();
  });
});
