import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { LibraryPromptStore } from '../application/library-prompt-store.js';
import { createFileLibraryPromptStore } from './file-library-prompt-store.js';

describe('createFileLibraryPromptStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'промпты');
  const createStore = (): LibraryPromptStore =>
    createFileLibraryPromptStore({ directory: directory(), logger: createCapturingLogger().logger });

  it('keeps both prompts when two stores over one folder create the same name at once', async () => {
    const savedAt = '2026-12-24T10:00:00.000Z';
    const firstStore = createStore();
    const secondStore = createStore();

    const [first, second] = await Promise.all([
      firstStore.createLibraryPrompt({ keepWorldNotes: false, name: 'Эля', text: 'Один.' }, savedAt),
      secondStore.createLibraryPrompt({ keepWorldNotes: false, name: 'Эля', text: 'Два.' }, savedAt),
    ]);

    expect(first.id).not.toBe(second.id);
    expect((await fs.readdir(directory())).sort()).toEqual([first.id, second.id].sort());
    expect(await secondStore.readLibraryPrompt(first.id)).toMatchObject({ name: 'Эля', text: 'Один.' });
    expect(await firstStore.readLibraryPrompt(second.id)).toMatchObject({ name: 'Эля', text: 'Два.' });
  });
});
