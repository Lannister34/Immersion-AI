import { assertWritablePromptTemplate, withPromptTemplateField } from '@immersion/domain/prompting';

import {
  type ChatGenerationSettingsRecord,
  type ChatWorldNotesRecord,
  createDefaultChatGenerationSettings,
  createDefaultChatWorldNotes,
} from '../domain/chat-records.js';
import { renderChatGreeting } from './chat-greeting.js';
import type { ChatCharacterRecord, ChatLibraryPromptRecord, ChatScenarioRecord } from './chats-ports.js';

export interface NewChatPlanInput {
  readonly character: ChatCharacterRecord | null;
  readonly libraryPrompt: ChatLibraryPromptRecord | null;
  readonly scenario: ChatScenarioRecord | null;
  readonly titleOverride: string | null;
  readonly userName: string;
  readonly userPersona: string;
}

export interface NewChatPlan {
  readonly generationSettings: ChatGenerationSettingsRecord;
  readonly greeting: string | null;
  readonly title: string;
  readonly worldNotes: ChatWorldNotesRecord;
}

function planTitle({ character, libraryPrompt, scenario, titleOverride }: NewChatPlanInput): string {
  const override = titleOverride?.trim();

  if (override) {
    return override;
  }
  if (scenario) {
    return scenario.name;
  }
  if (character) {
    return `Чат с ${character.name}`;
  }
  return libraryPrompt ? libraryPrompt.name : 'Новый чат';
}

function planGreeting({ character, scenario, userName, userPersona }: NewChatPlanInput): string | null {
  const template = (scenario ?? character)?.firstMessage ?? '';

  if (template.trim().length === 0) {
    return null;
  }
  return withPromptTemplateField(scenario ? 'scenario-first-message' : 'character-first-message', () =>
    renderChatGreeting(template, {
      character: character && {
        description: character.description,
        mesExample: character.exampleDialogue,
        name: character.name,
        personality: character.personality,
      },
      scenario: { content: scenario?.content ?? character?.scenario ?? null },
      user: { name: userName, persona: userPersona },
    }),
  );
}

function planGenerationSettings(libraryPrompt: ChatLibraryPromptRecord | null): ChatGenerationSettingsRecord {
  const defaults = createDefaultChatGenerationSettings();

  if (!libraryPrompt) {
    return defaults;
  }
  assertWritablePromptTemplate({ field: 'library-prompt-text', stored: null, template: libraryPrompt.text });
  return {
    ...defaults,
    systemPrompt: libraryPrompt.text,
    systemPromptOrigin: {
      baselineRevision: libraryPrompt.revision,
      baselineText: libraryPrompt.text,
      promptId: libraryPrompt.id,
    },
  };
}

export function planNewChat(input: NewChatPlanInput): NewChatPlan {
  return {
    generationSettings: planGenerationSettings(input.libraryPrompt),
    greeting: planGreeting(input),
    title: planTitle(input),
    worldNotes: { ...createDefaultChatWorldNotes(), enabled: input.libraryPrompt?.keepWorldNotes ?? false },
  };
}
