import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import { createEvent, fireEvent, screen } from '@testing-library/react';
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
    expect(main.style.outline).not.toBe('');

    dragLeave(main, target());
    expect(main.style.outline).toBe('');
  });
});
