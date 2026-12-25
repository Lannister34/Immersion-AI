import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';

import { searchCatalog } from '../../../shared/lib/catalog-search';

export const LIBRARY_PROMPT_SEARCH_PLACEHOLDER = 'Имя или начало текста…';

export function searchLibraryPrompts(
  items: readonly LibraryPromptSummaryDto[],
  query: string,
): readonly LibraryPromptSummaryDto[] {
  return searchCatalog(items, query, (prompt) => [prompt.name, prompt.preview]);
}
