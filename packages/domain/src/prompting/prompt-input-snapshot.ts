export interface PromptCharacterSnapshot {
  description: string | null;
  mesExample: string | null;
  name: string;
  personality: string | null;
  systemPrompt: string | null;
}

export interface PromptScenarioSnapshot {
  content: string | null;
}

export interface PromptUserSnapshot {
  name: string | null;
  persona: string | null;
}

export interface PromptSettingsSnapshot {
  defaultSystemPromptTemplate: string;
  systemPromptTemplate: string | null;
}

export interface PromptInputSnapshot {
  character: PromptCharacterSnapshot | null;
  chatSystemPrompt: string | null;
  scenario: PromptScenarioSnapshot | null;
  settings: PromptSettingsSnapshot;
  user: PromptUserSnapshot;
}

export interface BuildPromptInputSnapshotInput {
  character?: PromptCharacterSnapshot | null;
  chatSystemPrompt?: string | null;
  scenario?: PromptScenarioSnapshot | null;
  settings: {
    defaultSystemPromptTemplate: string;
    systemPromptTemplate?: string | null;
  };
  user?: {
    name?: string | null;
    persona?: string | null;
  };
}

function cloneCharacterSnapshot(character: PromptCharacterSnapshot): PromptCharacterSnapshot {
  return Object.freeze({
    description: character.description ?? null,
    mesExample: character.mesExample ?? null,
    name: character.name,
    personality: character.personality ?? null,
    systemPrompt: character.systemPrompt ?? null,
  });
}

function cloneScenarioSnapshot(scenario: PromptScenarioSnapshot): PromptScenarioSnapshot {
  return Object.freeze({
    content: scenario.content ?? null,
  });
}

function cloneUserSnapshot(user?: BuildPromptInputSnapshotInput['user']): PromptUserSnapshot {
  return Object.freeze({
    name: user?.name ?? null,
    persona: user?.persona ?? null,
  });
}

export function buildPromptInputSnapshot(input: BuildPromptInputSnapshotInput): PromptInputSnapshot {
  return Object.freeze({
    character: input.character ? cloneCharacterSnapshot(input.character) : null,
    chatSystemPrompt: input.chatSystemPrompt ?? null,
    scenario: input.scenario ? cloneScenarioSnapshot(input.scenario) : null,
    settings: Object.freeze({
      defaultSystemPromptTemplate: input.settings.defaultSystemPromptTemplate,
      systemPromptTemplate: input.settings.systemPromptTemplate ?? null,
    }),
    user: cloneUserSnapshot(input.user),
  });
}
