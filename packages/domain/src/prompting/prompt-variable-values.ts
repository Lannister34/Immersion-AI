import type { PromptInputSnapshot } from './prompt-input-snapshot.js';
import type { PromptVariableValues } from './prompt-variable-registry.js';

export function buildPromptVariableValues(snapshot: PromptInputSnapshot): PromptVariableValues {
  return Object.freeze({
    'character.description': snapshot.character?.description ?? null,
    'character.exampleDialogue': snapshot.character?.mesExample ?? null,
    'character.name': snapshot.character?.name ?? null,
    'character.personality': snapshot.character?.personality ?? null,
    'scenario.content': snapshot.scenario?.content ?? null,
    'user.name': snapshot.user.name,
    'user.persona': snapshot.user.persona,
  });
}
