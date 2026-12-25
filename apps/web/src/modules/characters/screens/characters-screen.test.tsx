import { fireEvent, screen } from '@testing-library/react';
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
