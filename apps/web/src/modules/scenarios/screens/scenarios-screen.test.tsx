import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { ScenariosScreen } from './scenarios-screen';

const SCENARIO_FILE = JSON.stringify({ content: 'Ночь в гавани.', name: 'Ночная гавань' });

function serveImportAnswer(answer: () => Response): { importRequests: () => number } {
  let importRequests = 0;
  stubFetch().mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/scenarios') && init?.method === 'POST') {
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
  fireEvent.change(input, { target: { files: [new File([content], 'Ночная гавань.json')] } });
}

describe('ScenariosScreen import', () => {
  it("shows the server's message for a problem the scenarios module reports", async () => {
    serveImportAnswer(() =>
      Response.json({ code: 'scenario_import_refused', message: 'Сценарий с таким именем уже есть.' }, { status: 409 }),
    );
    await renderWithProviders(<ScenariosScreen />);

    importFile(SCENARIO_FILE);

    expect(await screen.findByText('Сценарий с таким именем уже есть.')).toBeDefined();
  });

  it('shows its own message for an unexpected server failure', async () => {
    serveImportAnswer(() => Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 }));
    await renderWithProviders(<ScenariosScreen />);

    importFile(SCENARIO_FILE);

    expect(await screen.findByText('Не удалось импортировать сценарий.')).toBeDefined();
    expect(screen.queryByText('Unexpected error.')).toBeNull();
  });

  it('shows its own message for a bare HTTP 500', async () => {
    serveImportAnswer(() => new Response('', { status: 500 }));
    await renderWithProviders(<ScenariosScreen />);

    importFile(SCENARIO_FILE);

    expect(await screen.findByText('Не удалось импортировать сценарий.')).toBeDefined();
  });

  it('names the file as the problem, without schema details, when it is not a scenario', async () => {
    const server = serveImportAnswer(() => Response.json({}, { status: 201 }));
    await renderWithProviders(<ScenariosScreen />);

    importFile('[1, 2, 3]');

    expect(await screen.findByText('Не удалось прочитать файл сценария: нужен JSON-объект сценария.')).toBeDefined();
    expect(server.importRequests()).toBe(0);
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
