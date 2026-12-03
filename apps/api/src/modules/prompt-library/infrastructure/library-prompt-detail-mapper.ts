import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';

import { libraryPromptRevision } from '../application/library-prompt-revision.js';
import type { StoredLibraryPrompt, StoredLibraryPromptFields } from './stored-library-prompt.js';

const FILE_EXTENSION_PATTERN = /\.json$/iu;

function nameFromFileName(id: string): string {
  return id.replace(FILE_EXTENSION_PATTERN, '') || id;
}

export function storedLibraryPromptDetail(
  id: string,
  stored: StoredLibraryPrompt,
  modifiedAt: string,
): LibraryPromptDetailDto {
  return {
    builtIn: false,
    createdAt: stored.createdAt,
    id,
    keepWorldNotes: stored.keepWorldNotes,
    name: stored.name ?? nameFromFileName(id),
    revision: libraryPromptRevision(stored.text),
    text: stored.text,
    updatedAt: stored.updatedAt ?? modifiedAt,
  };
}

export function writtenLibraryPromptDetail(id: string, fields: StoredLibraryPromptFields): LibraryPromptDetailDto {
  return {
    builtIn: false,
    createdAt: fields.createdAt,
    id,
    keepWorldNotes: fields.keepWorldNotes,
    name: fields.name,
    revision: libraryPromptRevision(fields.text),
    text: fields.text,
    updatedAt: fields.updatedAt,
  };
}
