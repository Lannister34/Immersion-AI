import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import { createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { blockBrowserStorage } from '../../../test-support/block-browser-storage';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { CharactersScreen } from './characters-screen';

const VIEW_MODE_KEY = 'immersion.characters.view-mode';

async function renderLibrary() {
  stubFetch().mockImplementation(
    async () => new Response(JSON.stringify({ items: [] }), { headers: { 'Content-Type': 'application/json' } }),
  );
  await renderWithProviders(<CharactersScreen />);
  await screen.findByRole('heading', { name: 'Папка персонажей пуста' });
}

function shownViewMode(): string {
  return screen.getByTitle('Вид: список').getAttribute('aria-pressed') === 'true' ? 'list' : 'grid';
}

describe('CharactersScreen view mode', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('opens in the view an earlier visit saved', async () => {
    window.localStorage.setItem(VIEW_MODE_KEY, 'list');

    await renderLibrary();

    expect(shownViewMode()).toBe('list');
  });

  it('opens as a grid when the stored value names no view', async () => {
    window.localStorage.setItem(VIEW_MODE_KEY, '{"mode":"list"}');

    await renderLibrary();

    expect(shownViewMode()).toBe('grid');
  });

  it('remembers the view the user picks', async () => {
    await renderLibrary();

    fireEvent.click(screen.getByTitle('Вид: список'));

    expect(shownViewMode()).toBe('list');
    expect(window.localStorage.getItem(VIEW_MODE_KEY)).toBe('list');
  });

  it('opens and still switches views when the browser blocks site data', async () => {
    blockBrowserStorage();
    await renderLibrary();
    expect(shownViewMode()).toBe('grid');

    fireEvent.click(screen.getByTitle('Вид: список'));

    expect(shownViewMode()).toBe('list');
  });
});

function character(id: string, name: string, updatedAt: string): CharacterSummaryDto {
  return { avatarUrl: null, chatCount: 0, id, lastChatAt: null, name, updatedAt };
}

async function renderCards(items: readonly CharacterSummaryDto[]) {
  stubFetch().mockImplementation(async () => Response.json({ items }));
  window.localStorage.setItem(VIEW_MODE_KEY, 'list');
  await renderWithProviders(<CharactersScreen />);
  await screen.findByRole('table');
}

function shownNames(): (string | null)[] {
  return screen.queryAllByRole('row').flatMap((row) => row.querySelector('strong')?.textContent ?? []);
}

function searchFor(query: string): void {
  fireEvent.change(screen.getByPlaceholderText('Имя или файл…'), { target: { value: query } });
}

describe('CharactersScreen search and order', () => {
  const second = character('mayak.json', 'Клон 2', '2026-10-01T09:00:00.000Z');
  const tenth = character('gavan.json', 'Клон 10', '2026-10-02T09:00:00.000Z');

  afterEach(() => {
    window.localStorage.clear();
  });

  it('finds a character by its file name, which the search promises', async () => {
    await renderCards([second, tenth]);

    searchFor('mayak');

    expect(shownNames()).toEqual(['Клон 2']);
  });

  it('says that neither names nor files match when only the shared extension was typed', async () => {
    await renderCards([second, tenth]);

    searchFor('.json');

    expect(screen.getByText('Поиск не дал совпадений по имени или файлу.')).toBeDefined();
  });

  it('switches from the last change to names with numbers by value', async () => {
    await renderCards([second, tenth]);
    expect(shownNames()).toEqual(['Клон 10', 'Клон 2']);

    fireEvent.click(screen.getByTitle('Сортировка: по дате'));

    expect(shownNames()).toEqual(['Клон 2', 'Клон 10']);
  });
});

describe('CharactersScreen file drag', () => {
  const files = { dataTransfer: { dropEffect: 'none', files: [], types: ['Files'] } };

  function dragLeave(element: Element, relatedTarget: EventTarget | null): void {
    const event = createEvent.dragLeave(element, files);
    Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
    fireEvent(element, event);
  }

  it.each([
    ['the page around the screen', () => document.body],
    ['outside the window, which names no element', () => null],
  ])('keeps the outline over its own elements and drops it when the drag goes to %s', async (_case, target) => {
    await renderLibrary();
    const main = screen.getByRole('main');

    fireEvent.dragOver(main, files);
    dragLeave(main, screen.getByRole('heading', { name: 'Персонажи' }));
    expect(main.getAttribute('data-dragging')).toBe('true');

    dragLeave(main, target());
    expect(main.getAttribute('data-dragging')).toBe('false');
  });
});

describe('CharactersScreen load failure', () => {
  it('loads the list again when the retry is pressed', async () => {
    let failuresLeft = 1;
    stubFetch().mockImplementation(async (input) => {
      if (!String(input).startsWith('/api/characters')) return Response.json({ items: [] });
      if (failuresLeft === 0)
        return Response.json({ items: [character('mayak.json', 'Смотритель', '2026-10-01T09:00:00.000Z')] });
      failuresLeft -= 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<CharactersScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Смотритель')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить карточки' })).toBeNull();
  });

  it('offers the retry again when the list fails once more', async () => {
    let requests = 0;
    stubFetch().mockImplementation(async () => {
      requests += 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<CharactersScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(requests).toBe(2));

    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Повторить' })).disabled).toBe(false);
    expect(screen.getByRole('heading', { name: 'Не удалось загрузить карточки' })).toBeDefined();
  });
});

describe('CharactersScreen import', () => {
  it('says which field of a refused card is malformed', async () => {
    const message = 'Ошибка в поле «Первая фраза» карточки персонажа: блок {{#if …}} не закрыт — добавьте {{/if}}.';
    stubFetch().mockImplementation(async (_input, init) =>
      init?.method === 'POST'
        ? Response.json({ code: 'invalid_prompt_template', message }, { status: 422 })
        : Response.json({ items: [character('mayak.json', 'Смотритель', '2026-10-01T09:00:00.000Z')] }),
    );
    const { container } = await renderWithProviders(<CharactersScreen />);
    await screen.findByText('Смотритель');
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error('The import file input is missing.');

    fireEvent.change(input, { target: { files: [new File(['card'], 'irma.png', { type: 'image/png' })] } });

    expect(await screen.findByText(message)).toBeDefined();
  });

  it.each([
    [
      'picked',
      (file: File) => {
        const input = document.querySelector('input[type="file"]');
        if (!input) throw new Error('The import file input is missing.');
        fireEvent.change(input, { target: { files: [file] } });
      },
    ],
    [
      'dropped',
      (file: File) => fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [file], types: ['Files'] } }),
    ],
  ])('refuses a %s card over the size limit without sending it', async (_way, give) => {
    await renderLibrary();

    give(new File([new Uint8Array(LIBRARY_IMPORT_MAX_BYTES + 1)], 'irma.png', { type: 'image/png' }));

    expect(await screen.findByText('Файл больше 7 МБ — импорт невозможен.')).toBeDefined();
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  });
});
