import type { CharacterDetailDto } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createEditorDraftStore, type EditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { offeredVariables } from '../../../test-support/offered-variables';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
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
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(): string {
        return 'blob:avatar-preview';
      }
      static revokeObjectURL(): void {}
    },
  );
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
    type('Имя *', 'Шкипер');
    pickAvatar(first.container);

    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(server.avatarUploads).toBe(1));
    await waitFor(() => expect(store.read('character', null)).toBeNull());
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
