import type { CharacterSummaryDto } from '@immersion/contracts/characters';

import { compareLatestFirst, compareNames } from '../../../shared/lib/catalog-order';
import { searchCatalog } from '../../../shared/lib/catalog-search';

const CARD_FILE_EXTENSION = '.json';

export type CharacterSortMode = 'updated' | 'name';

export const CHARACTER_ORDER: Readonly<
  Record<CharacterSortMode, (left: CharacterSummaryDto, right: CharacterSummaryDto) => number>
> = {
  name: (left, right) => compareNames(left.name, right.name),
  updated: compareLatestFirst,
};

export const CHARACTER_SEARCH_PLACEHOLDER = 'Имя или файл…';

export function searchCharacters(items: readonly CharacterSummaryDto[], query: string): readonly CharacterSummaryDto[] {
  return searchCatalog(items, query, (character) => [
    character.name,
    { sharedEnding: CARD_FILE_EXTENSION, text: character.id },
  ]);
}
