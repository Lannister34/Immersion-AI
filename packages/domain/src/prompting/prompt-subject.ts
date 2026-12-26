import type { PromptCharacterSnapshot } from './prompt-input-snapshot.js';

export interface PromptCard {
  readonly character: PromptCharacterSnapshot;
  readonly scenario: string | null;
}

export interface PromptLibraryScenario {
  readonly concept: string | null;
  readonly content: string | null;
  readonly name: string;
}

export interface CharacterPromptSubject {
  readonly character: PromptCharacterSnapshot;
  readonly mode: 'character';
  readonly scene: string | null;
}

export interface PlainPromptSubject {
  readonly mode: 'plain';
}

export interface ScenarioPromptSubject {
  readonly concept: string | null;
  readonly mode: 'scenario';
  readonly name: string;
  readonly scene: string | null;
}

export type PromptSubject = CharacterPromptSubject | PlainPromptSubject | ScenarioPromptSubject;

export interface PromptSubjectSources {
  readonly card: PromptCard | null;
  readonly scenario: PromptLibraryScenario | null;
  readonly storedCharacterName: string | null;
}

function characterKnownByNameOnly(name: string): PromptCharacterSnapshot {
  return { description: null, mesExample: null, name, personality: null, systemPrompt: null };
}

export function resolvePromptSubject({ card, scenario, storedCharacterName }: PromptSubjectSources): PromptSubject {
  const scene = scenario?.content ?? scenario?.concept ?? null;

  if (card) {
    return { character: card.character, mode: 'character', scene: scene ?? card.scenario };
  }

  if (storedCharacterName !== null) {
    return { character: characterKnownByNameOnly(storedCharacterName), mode: 'character', scene };
  }

  if (scenario) {
    return { concept: scenario.concept, mode: 'scenario', name: scenario.name, scene };
  }

  return { mode: 'plain' };
}
