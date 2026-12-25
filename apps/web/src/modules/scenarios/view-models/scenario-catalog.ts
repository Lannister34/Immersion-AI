import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';

import { compareLatestFirst, compareNames } from '../../../shared/lib/catalog-order';
import { searchCatalog } from '../../../shared/lib/catalog-search';

export type ScenarioSortMode = 'updated' | 'name';

export const SCENARIO_ORDER: Readonly<
  Record<ScenarioSortMode, (left: ScenarioSummaryDto, right: ScenarioSummaryDto) => number>
> = {
  name: (left, right) => compareNames(left.name, right.name),
  updated: compareLatestFirst,
};

export const SCENARIO_SEARCH_PLACEHOLDER = 'Имя, концепт, тег…';

export function searchScenarios(items: readonly ScenarioSummaryDto[], query: string): readonly ScenarioSummaryDto[] {
  return searchCatalog(items, query, (scenario) => [
    scenario.name,
    scenario.concept ?? '',
    scenario.preview ?? '',
    ...scenario.tags,
  ]);
}
