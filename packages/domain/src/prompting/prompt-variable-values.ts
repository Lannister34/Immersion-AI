import type { PromptCharacterSnapshot, PromptScenarioSnapshot, PromptUserSnapshot } from './prompt-input-snapshot.js';
import type { PromptVariableValues } from './prompt-variable-registry.js';

export interface PromptVariableSource {
  character: Omit<PromptCharacterSnapshot, 'systemPrompt'> | null;
  scenario: PromptScenarioSnapshot | null;
  user: PromptUserSnapshot;
}

export function buildPromptVariableValues({ character, scenario, user }: PromptVariableSource): PromptVariableValues {
  return Object.freeze({
    'character.description': character?.description ?? null,
    'character.exampleDialogue': character?.mesExample ?? null,
    'character.name': character?.name ?? null,
    'character.personality': character?.personality ?? null,
    'scenario.content': scenario?.content ?? null,
    'user.name': user.name,
    'user.persona': user.persona,
  });
}
