import type { LorebookSummaryDto } from '@immersion/contracts/lorebooks';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { LorebooksScreen } from './lorebooks-screen';

const LOREBOOK_FILE = JSON.stringify({ entries: [{ content: 'Маяк горит.', keys: ['маяк'] }], name: 'Побережье' });

function serveImportAnswer(answer: () => Response): { importRequests: () => number } {
  let importRequests = 0;
  stubFetch().mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/lorebooks') && init?.method === 'POST') {
      importRequests += 1;
      return answer();
    }
    return Response.json({ items: [] });
  });
  return { importRequests: () => importRequests };
}

function importFile(content: string): void {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no import input');
  fireEvent.change(input, { target: { files: [new File([content], 'Побережье.json')] } });
}

describe('LorebooksScreen import', () => {
  it('keeps an entry that SillyTavern switched off switched off', async () => {
    const imported: unknown[] = [];
    stubFetch().mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        imported.push(JSON.parse(String(init.body)));
        return Response.json({ code: 'lorebook_import_refused', message: 'Не сохранено.' }, { status: 409 });
      }
      return Response.json({ items: [] });
    });
    await renderWithProviders(<LorebooksScreen />);

    importFile(
      JSON.stringify({
        entries: {
          0: { content: 'Порт живёт рыбой.', disable: false, key: ['порт'], order: 150 },
          1: { content: 'Смотритель и есть убийца.', disable: true, key: ['смотритель'], order: 100 },
        },
        name: 'Мыс',
      }),
    );

    expect(await screen.findByText('Не сохранено.')).toBeDefined();
    expect(imported).toMatchObject([
      {
        entries: [
          { enabled: true, keys: ['порт'], priority: 150 },
          { enabled: false, keys: ['смотритель'], priority: 100 },
        ],
      },
    ]);
  });

  it("shows the server's message for a problem the lorebooks module reports", async () => {
    serveImportAnswer(() =>
      Response.json({ code: 'lorebook_import_refused', message: 'Лорбук с таким именем уже есть.' }, { status: 409 }),
    );
    await renderWithProviders(<LorebooksScreen />);

    importFile(LOREBOOK_FILE);

    expect(await screen.findByText('Лорбук с таким именем уже есть.')).toBeDefined();
  });

  it('shows its own message for an unexpected server failure', async () => {
    serveImportAnswer(() => Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 }));
    await renderWithProviders(<LorebooksScreen />);

    importFile(LOREBOOK_FILE);

    expect(await screen.findByText('Не удалось импортировать лорбук.')).toBeDefined();
    expect(screen.queryByText('Unexpected error.')).toBeNull();
  });

  it('shows its own message for a bare HTTP 500', async () => {
    serveImportAnswer(() => new Response('', { status: 500 }));
    await renderWithProviders(<LorebooksScreen />);

    importFile(LOREBOOK_FILE);

    expect(await screen.findByText('Не удалось импортировать лорбук.')).toBeDefined();
  });

  it('names the file as the problem, without schema details, when it is not a lorebook', async () => {
    const server = serveImportAnswer(() => Response.json({}, { status: 201 }));
    await renderWithProviders(<LorebooksScreen />);

    importFile(JSON.stringify({ entries: [], name: '' }));

    expect(await screen.findByText('Не удалось прочитать файл лорбука: нужен JSON-объект лорбука.')).toBeDefined();
    expect(server.importRequests()).toBe(0);
  });
});

describe('LorebooksScreen filters', () => {
  const coast: LorebookSummaryDto = {
    entryCount: 1,
    id: 'coast.json',
    name: 'Том 10',
    tags: ['ёлки', 'море'],
    updatedAt: '2026-10-02T09:00:00.000Z',
  };
  const city: LorebookSummaryDto = { ...coast, id: 'city.json', name: 'Том 2', tags: ['море'] };

  function shownNames(): (string | null)[] {
    return screen.queryAllByText(/^Том /u).map((element) => element.textContent);
  }

  it('finds a lorebook by a tag, which the search promises', async () => {
    stubFetch().mockImplementation(async () => Response.json({ items: [coast, city] }));
    await renderWithProviders(<LorebooksScreen />);
    await screen.findByText('Том 10');

    fireEvent.change(screen.getByPlaceholderText('Имя или тег…'), { target: { value: 'елки' } });

    expect(shownNames()).toEqual(['Том 10']);
  });

  it('narrows the list by a pressed tag until it is pressed again', async () => {
    stubFetch().mockImplementation(async () => Response.json({ items: [coast, city] }));
    await renderWithProviders(<LorebooksScreen />);
    const tag = await screen.findByRole('button', { name: 'ёлки 1' });

    fireEvent.click(tag);
    expect(shownNames()).toEqual(['Том 10']);

    fireEvent.click(tag);
    expect(shownNames()).toEqual(['Том 10', 'Том 2']);
  });

  it('orders by name with numbers by value', async () => {
    stubFetch().mockImplementation(async () => Response.json({ items: [coast, city] }));
    await renderWithProviders(<LorebooksScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Активность ↓' }));

    expect(shownNames()).toEqual(['Том 2', 'Том 10']);
  });
});

describe('LorebooksScreen load failure', () => {
  it('loads the list again when the retry is pressed', async () => {
    let failuresLeft = 1;
    stubFetch().mockImplementation(async (input) => {
      if (!String(input).startsWith('/api/lorebooks')) return Response.json({ items: [] });
      if (failuresLeft === 0) {
        return Response.json({
          items: [
            { entryCount: 1, id: 'coast.json', name: 'Побережье', tags: [], updatedAt: '2026-10-02T09:00:00.000Z' },
          ],
        });
      }
      failuresLeft -= 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<LorebooksScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Побережье')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить лорбуки' })).toBeNull();
  });
});
