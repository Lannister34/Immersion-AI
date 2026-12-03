import { findBuiltInLibraryPrompt } from './built-in-library-prompts.js';
import { LibraryPromptNotFoundError, LibraryPromptReadOnlyError } from './library-prompt-errors.js';
import type { LibraryPromptStore } from './library-prompt-store.js';

export interface DeleteLibraryPromptDependencies {
  readonly libraryPromptStore: Pick<LibraryPromptStore, 'deleteLibraryPrompt'>;
}

export async function deleteLibraryPrompt(
  id: string,
  { libraryPromptStore }: DeleteLibraryPromptDependencies,
): Promise<void> {
  if (findBuiltInLibraryPrompt(id)) {
    throw new LibraryPromptReadOnlyError(id);
  }
  const removed = await libraryPromptStore.deleteLibraryPrompt(id);
  if (!removed) {
    throw new LibraryPromptNotFoundError(id);
  }
}
