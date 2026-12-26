import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../test-support/create-deferred';
import { renderHookWithProviders } from '../../test-support/render-with-providers';
import type { ImportFile } from '../lib/read-import-file';
import { useLibraryImport } from './use-library-import';

const SMALL_FILE = new File(['{}'], 'гавань.json');
const TOO_LARGE_FILE = new File([new Uint8Array(LIBRARY_IMPORT_MAX_BYTES + 1)], 'атлас.json');

async function renderImport(sendImport: () => Promise<string>) {
  const sent: string[] = [];
  const imported: string[] = [];
  const view = await renderHookWithProviders(() =>
    useLibraryImport({
      failureMessage: 'Не удалось импортировать карту.',
      onImported: async (response: string) => {
        imported.push(response);
      },
      sendImport: (command: ImportFile) => {
        sent.push(command.fileName);
        return sendImport();
      },
    }),
  );
  return { ...view, imported, sent };
}

describe('useLibraryImport', () => {
  it('sends the file under its name and hands the answer over', async () => {
    const { imported, result, sent } = await renderImport(async () => 'гавань');

    act(() => result.current.importFile(SMALL_FILE));

    await waitFor(() => expect(imported).toEqual(['гавань']));
    expect(sent).toEqual(['гавань.json']);
    expect(result.current.errorMessage).toBeNull();
  });

  it('clears the message of a refused file once the next import starts', async () => {
    const answer = createDeferred<string>();
    const { result, sent } = await renderImport(() => answer.promise);

    act(() => result.current.importFile(TOO_LARGE_FILE));
    expect(result.current.errorMessage).toBe('Файл больше 7 МБ — импорт невозможен.');
    expect(sent).toEqual([]);

    act(() => result.current.importFile(SMALL_FILE));
    expect(result.current.errorMessage).toBeNull();
    await waitFor(() => expect(sent).toEqual(['гавань.json']));

    await act(async () => answer.reject(new Error('offline')));
    await waitFor(() => expect(result.current.errorMessage).toBe('Не удалось импортировать карту.'));
  });

  it('takes no second file while an import runs', async () => {
    const answer = createDeferred<string>();
    const { imported, result, sent } = await renderImport(() => answer.promise);

    act(() => result.current.importFile(SMALL_FILE));
    await waitFor(() => expect(result.current.isPending).toBe(true));
    await waitFor(() => expect(sent).toEqual(['гавань.json']));
    act(() => result.current.importFile(SMALL_FILE));
    act(() => result.current.importFile(TOO_LARGE_FILE));
    await act(async () => answer.resolve('гавань'));

    await waitFor(() => expect(imported).toEqual(['гавань']));
    expect(sent).toEqual(['гавань.json']);
    expect(result.current.errorMessage).toBeNull();
  });
});
