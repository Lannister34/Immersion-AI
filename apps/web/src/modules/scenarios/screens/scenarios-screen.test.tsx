import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import type { ScenarioDetailDto, ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { ScenariosScreen } from './scenarios-screen';

const IMPORTED: ScenarioDetailDto = {
  concept: '',
  content: 'Ночь в гавани.',
  createdAt: null,
  firstMessage: '',
  id: 'Ночная гавань.json',
  name: 'Ночная гавань',
  tags: [],
  updatedAt: '2026-12-26T09:00:00.000Z',
};

function serveImportAnswer(answer: () => Response | Promise<Response>): { sentFiles: () => unknown[] } {
  const sentFiles: unknown[] = [];
  stubFetch().mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/scenarios/import') && init?.method === 'POST') {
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
  fireEvent.change(input, { target: { files: [new File([content], 'Ночная гавань.json')] } });
}

describe('ScenariosScreen import', () => {
  it('sends the file as it is, holds the button while the API works and then opens the scenario', async () => {
    const answer = createDeferred<Response>();
    const server = serveImportAnswer(() => answer.promise);
    const { router } = await renderWithProviders(<ScenariosScreen />);

    importFile('{"key": "море"}');

    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Импорт…' });
    expect(button.disabled).toBe(true);
    await waitFor(() =>
      expect(server.sentFiles()).toEqual([
        { contentBase64: 'eyJrZXkiOiAi0LzQvtGA0LUifQ==', fileName: 'Ночная гавань.json' },
      ]),
    );

    answer.resolve(Response.json({ scenario: IMPORTED }, { status: 201 }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/scenarios/Ночная гавань.json'));
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Импорт' })).disabled).toBe(false);
  });

  it("shows the API's reason for a file it refuses, until the next import", async () => {
    const answers = [
      () => Response.json({ code: 'invalid_scenario_file', message: 'Файл не является JSON.' }, { status: 400 }),
      () => Response.json({ scenario: IMPORTED }, { status: 201 }),
    ];
    const server = serveImportAnswer(() => answers.shift()?.() ?? new Response('', { status: 500 }));
    await renderWithProviders(<ScenariosScreen />);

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
    await renderWithProviders(<ScenariosScreen />);

    importFile('{}');

    expect(await screen.findByText('Не удалось импортировать сценарий.')).toBeDefined();
    expect(screen.queryByText(/Unexpected error|Too big/u)).toBeNull();
  });

  it('refuses a file over the size limit without sending it', async () => {
    const server = serveImportAnswer(() => Response.json({ scenario: IMPORTED }, { status: 201 }));
    await renderWithProviders(<ScenariosScreen />);

    importFile(new Uint8Array(LIBRARY_IMPORT_MAX_BYTES + 1));

    expect(await screen.findByText('Файл больше 7 МБ — импорт невозможен.')).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Импорт' }).disabled).toBe(false);
    expect(server.sentFiles()).toEqual([]);
  });
});

describe('ScenariosScreen filters', () => {
  const harbour: ScenarioSummaryDto = {
    concept: 'Контрабанда в порту.',
    createdAt: null,
    id: 'harbour.json',
    name: 'Ночь 10',
    preview: 'Контрабанда в порту.',
    tags: ['нуар', 'море'],
    updatedAt: '2026-10-02T09:00:00.000Z',
  };
  const forest: ScenarioSummaryDto = {
    ...harbour,
    concept: null,
    id: 'forest.json',
    name: 'Ночь 2',
    preview: null,
    tags: ['море'],
  };

  function shownNames(): (string | null)[] {
    return screen.queryAllByText(/^Ночь /u).map((element) => element.textContent);
  }

  async function renderScenarios() {
    stubFetch().mockImplementation(async () => Response.json({ items: [harbour, forest] }));
    await renderWithProviders(<ScenariosScreen />);
    await screen.findByText('Ночь 10');
  }

  it('finds a scenario by its concept, which the search promises', async () => {
    await renderScenarios();

    fireEvent.change(screen.getByPlaceholderText('Имя, концепт, тег…'), { target: { value: 'контрабанда' } });

    expect(shownNames()).toEqual(['Ночь 10']);
  });

  it('narrows the list by a pressed tag until it is pressed again', async () => {
    await renderScenarios();
    const tag = screen.getByRole('button', { name: 'нуар 1' });

    fireEvent.click(tag);
    expect(shownNames()).toEqual(['Ночь 10']);

    fireEvent.click(tag);
    expect(shownNames()).toEqual(['Ночь 10', 'Ночь 2']);
  });

  it('orders by name with numbers by value', async () => {
    await renderScenarios();

    fireEvent.click(screen.getByRole('button', { name: 'Активность ↓' }));

    expect(shownNames()).toEqual(['Ночь 2', 'Ночь 10']);
  });
});

describe('ScenariosScreen load failure', () => {
  it('loads the list again when the retry is pressed', async () => {
    let failuresLeft = 1;
    stubFetch().mockImplementation(async (input) => {
      if (!String(input).startsWith('/api/scenarios')) return Response.json({ items: [] });
      if (failuresLeft === 0) {
        return Response.json({
          items: [
            {
              concept: null,
              createdAt: null,
              id: 'harbour.json',
              name: 'Гавань',
              preview: null,
              tags: [],
              updatedAt: '2026-10-02T09:00:00.000Z',
            },
          ],
        });
      }
      failuresLeft -= 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<ScenariosScreen />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Гавань')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить сценарии' })).toBeNull();
  });
});
