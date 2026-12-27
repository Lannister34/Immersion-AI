import type { CharacterDraftFields } from '@immersion/contracts/generation';

import type { CharacterFormValues } from '../forms/character-form';

export function toCharacterDraftFields(values: CharacterFormValues): CharacterDraftFields {
  return {
    description: values.description,
    exampleDialogue: values.exampleDialogue,
    firstMessage: values.firstMessage,
    name: values.name,
    personality: values.personality,
    scenario: values.scenario,
  };
}
