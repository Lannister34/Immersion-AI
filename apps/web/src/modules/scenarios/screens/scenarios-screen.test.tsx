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
