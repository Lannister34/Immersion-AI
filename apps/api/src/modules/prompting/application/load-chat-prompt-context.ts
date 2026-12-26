import type { ChatSessionDto } from '@immersion/contracts/chats';
import { type PromptSubject, resolvePromptSubject } from '@immersion/domain/prompting';

import type { CharacterDetailReader, LorebookReader, ScenarioReader } from './prompting-ports.js';

export interface ChatPromptContext {
  lorebookSections: string[];
  subject: PromptSubject;
}

export interface LoadChatPromptContextDependencies {
  readonly characters: CharacterDetailReader;
  readonly lorebooks: LorebookReader;
  readonly scenarios: ScenarioReader;
}

const LOREBOOK_TRIGGER_LOOKBACK = 16;

function buildKeywordMatcher(keys: readonly string[]): ((haystack: string) => boolean) | null {
  const normalized = keys.map((key) => key.trim().toLowerCase()).filter((key) => key.length > 0);
  if (normalized.length === 0) return null;
  return (haystack) => {
    const lower = haystack.toLowerCase();
    return normalized.some((key) => lower.includes(key));
  };
}

async function loadPromptSubject(
  session: ChatSessionDto,
  { characters, scenarios }: LoadChatPromptContextDependencies,
): Promise<PromptSubject> {
  const card = session.characterId ? await characters.findCharacter(session.characterId) : null;
  const scenario = session.scenarioId ? await scenarios.findScenario(session.scenarioId) : null;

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
    storedCharacterName: session.characterName,
  });
}

export async function loadChatPromptContext(
  session: ChatSessionDto,
  dependencies: LoadChatPromptContextDependencies,
): Promise<ChatPromptContext> {
  const subject = await loadPromptSubject(session, dependencies);
  const lorebookSections = await collectLorebookSections(session, dependencies.lorebooks);

  return { lorebookSections, subject };
}

async function collectLorebookSections(session: ChatSessionDto, lorebooks: LorebookReader): Promise<string[]> {
  if (session.lorebookIds.length === 0) return [];

  const recentText = session.messages
    .slice(-LOREBOOK_TRIGGER_LOOKBACK)
    .map((message) => message.content)
    .join('\n');

  const sections: string[] = [];
  for (const lorebookId of session.lorebookIds) {
    const lorebook = await lorebooks.findLorebook(lorebookId);
    if (!lorebook) continue;

    const triggered: { content: string; priority: number; keys: string[] }[] = [];
    for (const entry of lorebook.entries) {
      if (!entry.enabled) continue;
      if (entry.content.trim().length === 0) continue;
      const matcher = buildKeywordMatcher(entry.keys);
      if (!matcher) continue;
      if (matcher(recentText)) {
        triggered.push({ content: entry.content.trim(), priority: entry.priority, keys: entry.keys });
      }
    }
    if (triggered.length === 0) continue;
    triggered.sort((left, right) => right.priority - left.priority);
    const body = triggered.map((entry) => `- (${entry.keys.join(', ')}): ${entry.content}`).join('\n');
    sections.push(`Lorebook «${lorebook.name}»:\n${body}`);
  }

  return sections;
}
