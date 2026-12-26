import type { CharacterDetailDto } from '@immersion/contracts/characters';

import { formatCommaList } from '../../../shared/lib/comma-list';
import type { CharacterFormValues } from './character-form';

export function toCharacterFormValues(detail: CharacterDetailDto | null): CharacterFormValues {
  return {
    description: detail?.description ?? '',
    exampleDialogue: detail?.exampleDialogue ?? '',
    firstMessage: detail?.firstMessage ?? '',
    name: detail?.name ?? '',
    personality: detail?.personality ?? '',
    scenario: detail?.scenario ?? '',
    systemPrompt: detail?.systemPrompt ?? '',
    tagsText: formatCommaList(detail?.tags ?? []),
  };
}
