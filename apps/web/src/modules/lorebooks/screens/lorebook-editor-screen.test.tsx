import {
  type LorebookDetailDto,
  type SaveLorebookCommand,
  SaveLorebookCommandSchema,
} from '@immersion/contracts/lorebooks';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore, type EditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { LorebookEditorScreen } from './lorebook-editor-screen';

const RESTORED_NOTICE = 'Восстановлен несохранённый черновик.';
const NO_ENTRIES = 'Записей пока нет.';

const SAVED_LOREBOOK: LorebookDetailDto = {
  createdAt: '2026-11-13T09:00:00.000Z',
  entries: [],
  id: 'port.json',
  name: 'Портовый город',
  tags: [],
  updatedAt: '2026-11-13T09:00:00.000Z',
};

async function openNewLorebook(editorDraftStore: EditorDraftStore) {
  stubFetch().mockImplementation(() => new Promise<Response>(() => {}));
  return renderWithProviders(<LorebookEditorScreen lorebookId={null} />, {
    editorDraftStore,
    queryClient: createTestQueryClient(),
  });
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label);
}

function type(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

describe('LorebookEditorScreen generation', () => {
  it('says why entries cannot be generated while the model is stopped', async () => {
    const notRunning = 'Встроенный сервер не запущен. Запустите модель на странице API.';
    stubFetch().mockImplementation((input) =>
      String(input).endsWith('/api/generation/readiness')
        ? Promise.resolve(
            Response.json({
              activeProvider: 'koboldcpp',
              issue: { code: 'builtin_runtime_not_running', message: notRunning },
              mode: 'builtin',
              runtime: null,
              status: 'blocked',
              visionSupport: 'unknown',
            }),
          )
        : new Promise<Response>(() => {}),
    );
    await renderWithProviders(<LorebookEditorScreen lorebookId={null} />);
    type('Концепт для генерации', 'город на краю штормового моря');

    expect(await screen.findByText(notRunning)).toBeDefined();
    const generate = screen.getByRole<HTMLButtonElement>('button', { name: /Сгенерировать записи/ });
    expect(generate.disabled).toBe(true);
    expect(generate.title).toBe(notRunning);
  });
});

describe('LorebookEditorScreen drafts', () => {
  it('brings back the name, the added entries and the generation concept of a new lorebook', async () => {
    const store = createEditorDraftStore();
    const first = await openNewLorebook(store);
    type('Название *', 'Портовый город');
    type('Концепт для генерации', 'город на краю штормового моря');
    fireEvent.click(screen.getByRole('button', { name: /Добавить запись/ }));
    expect(screen.queryByText(NO_ENTRIES, { exact: false })).toBeNull();
    first.unmount();

    await openNewLorebook(store);

    expect(field('Название *').value).toBe('Портовый город');
    expect(field('Концепт для генерации').value).toBe('город на краю штормового моря');
    expect(screen.queryByText(NO_ENTRIES, { exact: false })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('keeps a draft that holds only the generation concept, and discards it with the button', async () => {
    const store = createEditorDraftStore();
    const first = await openNewLorebook(store);
    type('Концепт для генерации', 'город на краю штормового моря');
    first.unmount();
    await openNewLorebook(store);
    expect(field('Концепт для генерации').value).toBe('город на краю штормового моря');

    fireEvent.click(screen.getByRole('button', { name: 'Отбросить черновик' }));

    expect(field('Концепт для генерации').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
    expect(store.read('lorebook', null)).toBeNull();
  });
});

describe('LorebookEditorScreen delete', () => {
  it('stays open and says why when the delete is refused', async () => {
    const refusal = { code: 'storage_file_busy', message: 'Лорбук занят другой программой.' };
    stubFetch().mockImplementation((input, init) => {
      if (!String(input).endsWith(`/api/lorebooks/${SAVED_LOREBOOK.id}`)) return new Promise<Response>(() => {});
      return Promise.resolve(
        init?.method === 'DELETE'
          ? Response.json(refusal, { status: 503 })
          : Response.json({ lorebook: SAVED_LOREBOOK }),
      );
    });
    await renderWithProviders(<LorebookEditorScreen lorebookId={SAVED_LOREBOOK.id} />);
    await screen.findByRole('heading', { level: 1, name: SAVED_LOREBOOK.name });

    fireEvent.click(screen.getByRole('button', { name: /Удалить/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe(refusal.message);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Да, удалить' }).disabled).toBe(false);
    expect(field('Название *').value).toBe(SAVED_LOREBOOK.name);
  });
});

describe('LorebookEditorScreen save', () => {
  const LIGHTHOUSE = { content: 'Маяк погас.', enabled: false, id: '0', keys: ['маяк'], priority: 150 };

  function serveLorebook() {
    let stored: LorebookDetailDto = { ...SAVED_LOREBOOK, entries: [LIGHTHOUSE] };
    const commands: SaveLorebookCommand[] = [];
    const answers: (() => void)[] = [];

    stubFetch().mockImplementation((input, init) => {
      if (!String(input).endsWith(`/api/lorebooks/${SAVED_LOREBOOK.id}`)) return new Promise<Response>(() => {});
      if (init?.method !== 'PUT') return Promise.resolve(Response.json({ lorebook: stored }));

      const command = SaveLorebookCommandSchema.parse(JSON.parse(String(init.body)));
      commands.push(command);
      stored = {
        ...stored,
        entries: command.entries.map((entry, index) => ({ ...entry, id: entry.id ?? String(index) })),
        name: command.name,
        updatedAt: `2026-11-13T10:00:0${commands.length}.000Z`,
      };
      const answered = Response.json({ lorebook: stored });
      return new Promise<Response>((resolve) => {
        answers.push(() => resolve(answered));
      });
    });

    return { answers, commands };
  }

  const saveButton = (name = 'Сохранить'): HTMLButtonElement => screen.getByRole('button', { name });
  const priorities = (): HTMLInputElement[] => screen.getAllByLabelText('приоритет');

  async function openLorebook(): Promise<void> {
    await renderWithProviders(<LorebookEditorScreen lorebookId={SAVED_LOREBOOK.id} />);
    await waitFor(() => expect(priorities()).toHaveLength(1));
  }

  async function submit({ answers }: ReturnType<typeof serveLorebook>, beforeAnswer = () => {}): Promise<void> {
    const pending = answers.length;
    fireEvent.click(saveButton());
    await waitFor(() => expect(answers).toHaveLength(pending + 1));
    beforeAnswer();
    answers[pending]?.();
    await screen.findByRole('button', { name: 'Сохранить' });
  }

  it('shows a SillyTavern order as the priority, in a field that accepts it', async () => {
    serveLorebook();
    await openLorebook();

    expect(priorities()[0]?.value).toBe('150');
    expect(priorities()[0]?.checkValidity()).toBe(true);
  });

  it('sends the id a new entry got from the first save with the second one, without a reload', async () => {
    const server = serveLorebook();
    await openLorebook();
    fireEvent.click(screen.getByRole('button', { name: /Добавить запись/ }));

    await submit(server);
    expect(saveButton().disabled).toBe(true);
    type('Название *', 'Порт у мыса');
    await submit(server);

    expect(server.commands.map(({ entries }) => entries.map(({ id }) => id))).toEqual([
      ['0', null],
      ['0', '1'],
    ]);
    expect(server.commands[1]?.entries[0]).toEqual(LIGHTHOUSE);
  });

  it('keeps an entry added while the save runs, and still learns the ids of the saved ones', async () => {
    const server = serveLorebook();
    await openLorebook();
    fireEvent.click(screen.getByRole('button', { name: /Добавить запись/ }));

    await submit(server, () => fireEvent.click(screen.getByRole('button', { name: /Добавить запись/ })));
    expect(priorities()).toHaveLength(3);
    await submit(server);

    expect(server.commands[1]?.entries.map(({ id }) => id)).toEqual(['0', '1', null]);
  });
});
