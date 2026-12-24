import type { CharacterDetailDto } from '@immersion/contracts/characters';
import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';
import type { SettingsProfile } from '@immersion/contracts/settings';
import type { ReplyBudgetSettings } from '@immersion/domain/prompting';

import type { ChatSummaryRecord } from '../domain/chat-records.js';
import type { ChatSearchQuery } from './chat-search-query.js';

export type ChatCharacterRecord = Pick<
  CharacterDetailDto,
  'description' | 'exampleDialogue' | 'firstMessage' | 'id' | 'name' | 'personality' | 'scenario'
>;

export type ChatScenarioRecord = Pick<ScenarioDetailDto, 'content' | 'firstMessage' | 'id' | 'name'>;

export interface ChatCharacterReader {
  getCharacter(characterId: string): Promise<ChatCharacterRecord>;
}

export type ChatLibraryPromptRecord = Pick<
  LibraryPromptDetailDto,
  'id' | 'keepWorldNotes' | 'name' | 'revision' | 'text'
>;

export interface ChatLibraryPromptReader {
  getLibraryPrompt(promptId: string): Promise<ChatLibraryPromptRecord>;
}

export interface ChatScenarioReader {
  getScenario(scenarioId: string): Promise<ChatScenarioRecord>;
}

export interface ProfileUserNameSource {
  getProfileUserName(): string;
}

export interface ProfileUserPersonaOverview {
  readonly profile: Pick<SettingsProfile, 'userPersona'>;
}

export interface ProfileUserPersonaSource {
  getSettingsOverview(): ProfileUserPersonaOverview;
}

export interface SamplerPresetReader {
  findSamplerPreset(presetId: string): ReplyBudgetSettings | null;
}

export interface ChatListIndexPort {
  listChatSummaries(options: ChatSearchQuery): Promise<ChatSummaryRecord[]>;
}
