import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';

import { formatCommaList } from '../../../shared/lib/comma-list';
import type { ScenarioFormValues } from './scenario-form';

export function toScenarioFormValues(detail: ScenarioDetailDto | null): ScenarioFormValues {
  return {
    concept: detail?.concept ?? '',
    content: detail?.content ?? '',
    firstMessage: detail?.firstMessage ?? '',
    name: detail?.name ?? '',
    tagsText: formatCommaList(detail?.tags ?? []),
  };
}
