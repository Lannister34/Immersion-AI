import type { LorebookSummaryDto } from '@immersion/contracts/lorebooks';

import { compareLatestFirst, compareNames } from '../../../shared/lib/catalog-order';
import { searchCatalog } from '../../../shared/lib/catalog-search';

export type LorebookSortMode = 'updated' | 'name' | 'entries';

export const LOREBOOK_ORDER: Readonly<
  Record<LorebookSortMode, (left: LorebookSummaryDto, right: LorebookSummaryDto) => number>
> = {
  entries: (left, right) => right.entryCount - left.entryCount,
  name: (left, right) => compareNames(left.name, right.name),
  updated: compareLatestFirst,
};

export const LOREBOOK_SEARCH_PLACEHOLDER = 'Имя или тег…';

export function searchLorebooks(items: readonly LorebookSummaryDto[], query: string): readonly LorebookSummaryDto[] {
  return searchCatalog(items, query, (lorebook) => [lorebook.name, ...lorebook.tags]);
}
