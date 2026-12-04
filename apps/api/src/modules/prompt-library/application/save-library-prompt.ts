import type {
  CreateLibraryPromptCommand,
  LibraryPromptDetailDto,
  UpdateLibraryPromptCommand,
} from '@immersion/contracts/prompt-library';

import type { Clock } from '../../../platform/clock/clock.js';
import { findBuiltInLibraryPrompt } from './built-in-library-prompts.js';
import {
  LibraryPromptConflictError,
  LibraryPromptNotFoundError,
  LibraryPromptReadOnlyError,
} from './library-prompt-errors.js';
import type { LibraryPromptStore } from './library-prompt-store.js';

export interface SaveLibraryPromptDependencies {
  readonly clock: Clock;
  readonly libraryPromptStore: Pick<LibraryPromptStore, 'createLibraryPrompt' | 'updateLibraryPrompt'>;
}

export async function createLibraryPrompt(
  command: CreateLibraryPromptCommand,
  { clock, libraryPromptStore }: SaveLibraryPromptDependencies,
): Promise<LibraryPromptDetailDto> {
  return libraryPromptStore.createLibraryPrompt(
    { keepWorldNotes: command.keepWorldNotes, name: command.name, text: command.text },
    clock.now().toISOString(),
  );
}

export async function updateLibraryPrompt(
  id: string,
  command: UpdateLibraryPromptCommand,
  { clock, libraryPromptStore }: SaveLibraryPromptDependencies,
): Promise<LibraryPromptDetailDto> {
  if (findBuiltInLibraryPrompt(id)) {
    throw new LibraryPromptReadOnlyError(id);
  }

  const { expectedRevision } = command;
  const updated = await libraryPromptStore.updateLibraryPrompt(
    id,
    {
      text: command.text,
      ...(command.name === undefined ? {} : { name: command.name }),
      ...(command.keepWorldNotes === undefined ? {} : { keepWorldNotes: command.keepWorldNotes }),
    },
    clock.now().toISOString(),
    {
      assertWritable: (current) => {
        if (current.revision !== expectedRevision) {
          throw new LibraryPromptConflictError(id, expectedRevision, current.revision);
        }
      },
    },
  );

  if (!updated) {
    throw new LibraryPromptNotFoundError(id);
  }
  return updated;
}
