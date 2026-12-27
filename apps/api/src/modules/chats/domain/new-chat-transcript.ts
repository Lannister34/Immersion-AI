import { blankTranscriptHeader } from './blank-transcript-header.js';
import {
  type AppendChatMessageInput,
  type ChatGenerationSettingsRecord,
  type ChatWorldNotesRecord,
  createDefaultChatGenerationSettings,
  createDefaultChatWorldNotes,
} from './chat-records.js';
import type { ChatTranscript } from './chat-transcript.js';
import { newTranscriptMessage } from './new-transcript-message.js';
import { trimmedOrNull } from './trimmed-or-null.js';

export interface NewChatInput {
  characterId?: string | null;
  characterName?: string | null;
  scenarioId?: string | null;
  scenarioName?: string | null;
  lorebookIds?: string[];
  createdAt: string;
  generationSettings?: ChatGenerationSettingsRecord;
  id: string;
  seedMessages?: AppendChatMessageInput[];
  title: string;
  userName: string;
  worldNotes?: ChatWorldNotesRecord;
}

export function newChatTranscript(chat: NewChatInput): ChatTranscript {
  return {
    chatId: chat.id,
    header: {
      ...blankTranscriptHeader(),
      characterId: trimmedOrNull(chat.characterId ?? null),
      characterName: trimmedOrNull(chat.characterName ?? null),
      createdAt: chat.createdAt,
      generationSettings: chat.generationSettings ?? createDefaultChatGenerationSettings(),
      lorebookIds: chat.lorebookIds ?? [],
      scenarioId: trimmedOrNull(chat.scenarioId ?? null),
      scenarioName: trimmedOrNull(chat.scenarioName ?? null),
      title: chat.title.trim(),
      updatedAt: chat.createdAt,
      userName: trimmedOrNull(chat.userName),
      worldNotes: chat.worldNotes ?? createDefaultChatWorldNotes(),
    },
    messages: (chat.seedMessages ?? []).map(newTranscriptMessage),
  };
}
