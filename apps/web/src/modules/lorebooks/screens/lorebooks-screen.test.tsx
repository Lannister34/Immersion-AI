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
