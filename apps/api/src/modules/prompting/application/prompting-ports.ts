import type { CharacterDetailDto } from '@immersion/contracts/characters';
import type { LorebookEntryDto } from '@immersion/contracts/lorebooks';
import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';

export type PromptCharacterRecord = Pick<
  CharacterDetailDto,
  'description' | 'exampleDialogue' | 'name' | 'personality' | 'scenario' | 'systemPrompt'
>;

export interface PromptLorebookRecord {
  readonly entries: readonly Omit<LorebookEntryDto, 'id'>[];
  readonly name: string;
}

export type PromptScenarioRecord = Pick<ScenarioDetailDto, 'concept' | 'content' | 'name'>;

export interface CharacterDetailReader {
  findCharacter(characterId: string): Promise<PromptCharacterRecord | null>;
}

export interface LorebookReader {
  findLorebook(lorebookId: string): Promise<PromptLorebookRecord | null>;
}

export interface ScenarioReader {
  findScenario(scenarioId: string): Promise<PromptScenarioRecord | null>;
}
