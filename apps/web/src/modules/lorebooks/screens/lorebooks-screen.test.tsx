import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import type { LorebookDetailDto, LorebookSummaryDto } from '@immersion/contracts/lorebooks';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { LorebooksScreen } from './lorebooks-screen';

const IMPORTED: LorebookDetailDto = {
  createdAt: null,
  entries: [],
  id: 'Побережье.json',
  name: 'Побережье',
  tags: [],
  updatedAt: '2026-12-26T09:00:00.000Z',
};

function serveImportAnswer(answer: () => Response | Promise<Response>): { sentFiles: () => unknown[] } {
  const sentFiles: unknown[] = [];
  stubFetch().mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/lorebooks/import') && init?.method === 'POST') {
      sentFiles.push(JSON.parse(String(init.body)));
      return answer();
    }
    return Response.json({ items: [] });
  });
  return { sentFiles: () => sentFiles };
}

function importFile(content: BlobPart): void {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no import input');
  fireEvent.change(input, { target: { files: [new File([content], 'Побережье.json')] } });
}

describe('LorebooksScreen import', () => {
  it('sends the file as it is, holds the button while the API works and then opens the lorebook', async () => {
    const answer = createDeferred<Response>();
    const server = serveImportAnswer(() => answer.promise);
    const { router } = await renderWithProviders(<LorebooksScreen />);

    importFile('{"key": "море"}');

    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Импорт…' });
    expect(button.disabled).toBe(true);
    await waitFor(() =>
      expect(server.sentFiles()).toEqual([
        { contentBase64: 'eyJrZXkiOiAi0LzQvtGA0LUifQ==', fileName: 'Побережье.json' },
      ]),
    );

    answer.resolve(Response.json({ lorebook: IMPORTED }, { status: 201 }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/lorebooks/Побережье.json'));
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Импорт' })).disabled).toBe(false);
  });

  it("shows the API's reason for a file it refuses, until the next import", async () => {
    const answers = [
      () => Response.json({ code: 'invalid_lorebook_file', message: 'Файл не является JSON.' }, { status: 400 }),
      () => Response.json({ lorebook: IMPORTED }, { status: 201 }),
    ];
    const server = serveImportAnswer(() => answers.shift()?.() ?? new Response('', { status: 500 }));
    await renderWithProviders(<LorebooksScreen />);

    importFile('не JSON');
    expect(await screen.findByText('Файл не является JSON.')).toBeDefined();

    importFile('{}');
    await waitFor(() => expect(server.sentFiles()).toHaveLength(2));
    expect(screen.queryByText('Файл не является JSON.')).toBeNull();
  });

  it.each([
    [
      'an unexpected server failure',
      () => Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 }),
    ],
    [
      'a refusal of the request itself',
      () => Response.json({ code: 'validation_error', message: 'fileName: Too big' }, { status: 400 }),
    ],
    ['a bare HTTP 500', () => new Response('', { status: 500 })],
  ])('shows its own message, without technical text, for %s', async (_case, answer) => {
    serveImportAnswer(answer);
    await renderWithProviders(<LorebooksScreen />);

    importFile('{}');

    expect(await screen.findByText('Не удалось импортировать лорбук.')).toBeDefined();
    expect(screen.queryByText(/Unexpected error|Too big/u)).toBeNull();
  });

  it('refuses a file over the size limit without sending it', async () => {
    const server = serveImportAnswer(() => Response.json({ lorebook: IMPORTED }, { status: 201 }));
    await renderWithProviders(<LorebooksScreen />);

    importFile(new Uint8Array(LIBRARY_IMPORT_MAX_BYTES + 1));

    expect(await screen.findByText('Файл больше 7 МБ — импорт невозможен.')).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Импорт' }).disabled).toBe(false);
    expect(server.sentFiles()).toEqual([]);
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
