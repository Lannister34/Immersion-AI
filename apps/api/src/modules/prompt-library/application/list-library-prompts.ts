import {
  type LibraryPromptDetailDto,
  type LibraryPromptListResponse,
  LibraryPromptListResponseSchema,
  type LibraryPromptSummaryDto,
} from '@immersion/contracts/prompt-library';

import { BUILT_IN_LIBRARY_PROMPTS } from './built-in-library-prompts.js';
import type { LibraryPromptStore } from './library-prompt-store.js';

const PREVIEW_MAX_LENGTH = 240;

export interface ListLibraryPromptsDependencies {
  readonly libraryPromptStore: Pick<LibraryPromptStore, 'listLibraryPrompts'>;
}

function toSummary(prompt: LibraryPromptDetailDto): LibraryPromptSummaryDto {
  return {
    builtIn: prompt.builtIn,
    id: prompt.id,
    keepWorldNotes: prompt.keepWorldNotes,
    name: prompt.name,
    preview: Array.from(prompt.text.replace(/\s+/gu, ' ').trim()).slice(0, PREVIEW_MAX_LENGTH).join(''),
    revision: prompt.revision,
    updatedAt: prompt.updatedAt,
  };
}

function byLatestUpdate(left: LibraryPromptDetailDto, right: LibraryPromptDetailDto): number {
  return (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '') || left.id.localeCompare(right.id);
}

export async function listLibraryPrompts({
  libraryPromptStore,
}: ListLibraryPromptsDependencies): Promise<LibraryPromptListResponse> {
  const stored = await libraryPromptStore.listLibraryPrompts();
  const items = [...BUILT_IN_LIBRARY_PROMPTS, ...stored.sort(byLatestUpdate)].map(toSummary);
  return LibraryPromptListResponseSchema.parse({ items });
}
