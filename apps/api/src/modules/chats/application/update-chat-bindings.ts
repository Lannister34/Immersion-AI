import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { type ChatBindingsPatch, rebindTranscript, touchTranscript } from '../domain/transcript-header-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ChatCharacterReader, ChatScenarioReader, ProfileUserNameSource } from './chats-ports.js';

export interface UpdateChatBindingsInput {
  chatId: string;
  characterId?: string | null | undefined;
  scenarioId?: string | null | undefined;
}

export interface UpdateChatBindingsDependencies {
  readonly characters: ChatCharacterReader;
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly scenarios: ChatScenarioReader;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatBindings(
  input: UpdateChatBindingsInput,
  { characters, clock, profile, scenarios, transcripts }: UpdateChatBindingsDependencies,
): Promise<ChatSessionDto> {
  const updates: ChatBindingsPatch = {};

  if (input.characterId !== undefined) {
    if (input.characterId === null || input.characterId === '') {
      updates.characterId = null;
      updates.characterName = null;
    } else {
      const character = await characters.getCharacter(input.characterId);
      updates.characterId = character.id;
      updates.characterName = character.name;
    }
  }

  if (input.scenarioId !== undefined) {
    if (input.scenarioId === null || input.scenarioId === '') {
      updates.scenarioId = null;
      updates.scenarioName = null;
    } else {
      const scenario = await scenarios.getScenario(input.scenarioId);
      updates.scenarioId = scenario.id;
      updates.scenarioName = scenario.name;
    }
  }

  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(input.chatId, (transcript) =>
    touchTranscript(rebindTranscript(transcript, updates), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
