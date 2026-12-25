import crypto from 'node:crypto';

import { type CreateChatCommand, type CreateChatResponse, CreateChatResponseSchema } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type {
  ChatCharacterReader,
  ChatLibraryPromptReader,
  ChatScenarioReader,
  ProfileUserNameSource,
  ProfileUserPersonaSource,
} from './chats-ports.js';
import { planNewChat } from './plan-new-chat.js';

export interface CreateChatDependencies {
  readonly characters: ChatCharacterReader;
  readonly chatRepository: Pick<ChatRepository, 'createGenericChat'>;
  readonly clock: Clock;
  readonly libraryPrompts: ChatLibraryPromptReader;
  readonly profile: ProfileUserNameSource & ProfileUserPersonaSource;
  readonly scenarios: ChatScenarioReader;
}

export async function createChat(
  command: CreateChatCommand,
  { characters, chatRepository, clock, libraryPrompts, profile, scenarios }: CreateChatDependencies,
): Promise<CreateChatResponse> {
  const createdAt = clock.now().toISOString();
  const userName = profile.getProfileUserName();
  const { userPersona } = profile.getSettingsOverview().profile;

  const libraryPrompt = command.systemPromptId ? await libraryPrompts.getLibraryPrompt(command.systemPromptId) : null;
  const scenario = command.scenarioId ? await scenarios.getScenario(command.scenarioId) : null;
  const character = command.characterId ? await characters.getCharacter(command.characterId) : null;

  const { generationSettings, greeting, title, worldNotes } = planNewChat({
    character,
    libraryPrompt,
    scenario,
    titleOverride: command.title ?? null,
    userName,
    userPersona,
  });

  const summary = await chatRepository.createGenericChat({
    characterId: character?.id ?? null,
    characterName: character?.name ?? null,
    scenarioId: scenario?.id ?? null,
    scenarioName: scenario?.name ?? null,
    lorebookIds: command.lorebookIds ?? [],
    createdAt,
    generationSettings,
    id: crypto.randomUUID(),
    seedMessages: greeting === null ? [] : [{ content: greeting, createdAt, role: 'assistant' }],
    title,
    userName,
    worldNotes,
  });

  return CreateChatResponseSchema.parse({
    chat: toChatSummaryDto(summary),
  });
}
