import type { ChatMessageDto, ChatSessionDto, ChatWorldNotesDto } from '@immersion/contracts/chats';

import { chatGenerationSettingsFixture } from './chat-generation-settings-fixture.js';
import { disabledWorldNotes } from './world-notes-fixture.js';

export interface ChatSessionFixtureOptions {
  readonly additionalInstructions?: string | null;
  readonly characterId?: string | null;
  readonly characterName?: string | null;
  readonly lorebookIds?: string[];
  readonly messages?: ChatMessageDto[];
  readonly scenarioId?: string | null;
  readonly scenarioName?: string | null;
  readonly systemPrompt?: string | null;
  readonly title?: string;
  readonly userName?: string;
  readonly worldNotes?: ChatWorldNotesDto;
}

export function chatSessionFixture({
  additionalInstructions = null,
  characterId = null,
  characterName = null,
  lorebookIds = [],
  messages = [],
  scenarioId = null,
  scenarioName = null,
  systemPrompt = null,
  title = 'Prompt test',
  userName = 'Tester',
  worldNotes = disabledWorldNotes(),
}: ChatSessionFixtureOptions = {}): ChatSessionDto {
  return {
    characterAvatarUrl: null,
    characterId,
    characterName,
    scenarioId,
    scenarioName,
    lorebookIds,
    chat: {
      characterAvatarUrl: null,
      characterId,
      characterName,
      scenarioId,
      scenarioName,
      lorebookIds,
      createdAt: '2026-01-01T00:00:00.000Z',
      id: 'chat-1',
      lastMessagePreview: null,
      messageCount: messages.length,
      title,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    generationSettings: chatGenerationSettingsFixture({ additionalInstructions, systemPrompt }),
    messages,
    userName,
    worldNotes,
  };
}
