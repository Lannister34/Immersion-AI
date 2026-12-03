import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';

import { findBuiltInLibraryPrompt } from './built-in-library-prompts.js';
import { LibraryPromptNotFoundError } from './library-prompt-errors.js';
import type { LibraryPromptStore } from './library-prompt-store.js';

export interface GetLibraryPromptDependencies {
  readonly libraryPromptStore: Pick<LibraryPromptStore, 'readLibraryPrompt'>;
}

export async function getLibraryPrompt(
  id: string,
  { libraryPromptStore }: GetLibraryPromptDependencies,
): Promise<LibraryPromptDetailDto> {
  const prompt = findBuiltInLibraryPrompt(id) ?? (await libraryPromptStore.readLibraryPrompt(id));
  if (!prompt) {
    throw new LibraryPromptNotFoundError(id);
  }
  return prompt;
}
