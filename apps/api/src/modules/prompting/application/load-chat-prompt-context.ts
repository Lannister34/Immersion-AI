import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { PromptMissingReferences } from '@immersion/contracts/generation';
import {
  buildLorebookSections,
  type PromptSubject,
  resolvePromptSubject,
  selectTriggeredLorebooks,
} from '@immersion/domain/prompting';

import { mapWithConcurrency } from '../../../platform/concurrency/map-with-concurrency.js';
import type {
  CharacterDetailReader,
  LorebookReader,
  PromptCharacterRecord,
  PromptScenarioRecord,
  ScenarioReader,
} from './prompting-ports.js';

export interface ChatPromptContext {
  lorebookSections: string[];
  missingReferences: PromptMissingReferences;
  subject: PromptSubject;
}

export interface LoadChatPromptContextDependencies {
  readonly characters: CharacterDetailReader;
  readonly lorebooks: LorebookReader;
  readonly scenarios: ScenarioReader;
}

const MAX_PARALLEL_LOREBOOK_READS = 4;

function toPromptSubject(
  card: PromptCharacterRecord | null,
  scenario: PromptScenarioRecord | null,
  storedCharacterName: string | null,
): PromptSubject {
  return resolvePromptSubject({
    card: card && {
      character: {
        description: card.description.trim() || null,
        mesExample: card.exampleDialogue.trim() || null,
        name: card.name,
        personality: card.personality.trim() || null,
        systemPrompt: card.systemPrompt.trim() || null,
      },
      scenario: card.scenario.trim() || null,
    },
    scenario: scenario && {
      concept: scenario.concept.trim() || null,
      content: scenario.content.trim() || null,
      name: scenario.name,
    },
    storedCharacterName,
  });
}

export async function loadChatPromptContext(
  session: ChatSessionDto,
  { characters, lorebooks, scenarios }: LoadChatPromptContextDependencies,
): Promise<ChatPromptContext> {
  const card = session.characterId ? await characters.findCharacter(session.characterId) : null;
  const scenario = session.scenarioId ? await scenarios.findScenario(session.scenarioId) : null;
  const boundLorebooks = await mapWithConcurrency(session.lorebookIds, MAX_PARALLEL_LOREBOOK_READS, (id) =>
    lorebooks.findLorebook(id),
  );
  const loadedLorebooks = boundLorebooks.filter((lorebook) => lorebook !== null);
  const missingLorebookIds = session.lorebookIds.filter((_, index) => boundLorebooks[index] === null);

  return {
    lorebookSections: buildLorebookSections(selectTriggeredLorebooks(loadedLorebooks, session.messages)),
    missingReferences: {
      characterId: card ? null : session.characterId || null,
      lorebookIds: [...new Set(missingLorebookIds)],
      scenarioId: scenario ? null : session.scenarioId || null,
    },
    subject: toPromptSubject(card, scenario, session.characterName),
  };
}
