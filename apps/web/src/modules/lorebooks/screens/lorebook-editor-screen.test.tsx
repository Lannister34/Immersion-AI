import type { LorebookDetailDto } from '@immersion/contracts/lorebooks';
import { fireEvent, screen } from '@testing-library/react';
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
