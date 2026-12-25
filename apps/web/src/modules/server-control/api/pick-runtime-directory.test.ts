import { afterEach, describe, expect, it, vi } from 'vitest';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { stubFetch } from '../../../test-support/stub-fetch';
import { pickRuntimeDirectory } from './pick-runtime-directory';

const API_DIALOG_LIMIT_MS = 5 * 60_000;
const PICKER_FAILED = {
  code: 'directory_picker_failed',
  message: 'Не удалось открыть системный диалог выбора каталога. Введите путь вручную.',
};

describe('pickRuntimeDirectory', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits past the five minutes the API gives the dialog, so its own message reaches the user', async () => {
    vi.useFakeTimers();
    stubFetch().mockImplementation(
      (_input, init) =>
        new Promise((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
          setTimeout(() => resolve(Response.json(PICKER_FAILED, { status: 502 })), API_DIALOG_LIMIT_MS + 1_000);
        }),
    );

    const shown = pickRuntimeDirectory({ initialPath: '' }).then(
      () => null,
      (error: unknown) => getApiErrorMessage(error, 'Не удалось открыть системный диалог.'),
    );
    await vi.advanceTimersByTimeAsync(API_DIALOG_LIMIT_MS + 1_000);

    await expect(shown).resolves.toBe(PICKER_FAILED.message);
  });
});
