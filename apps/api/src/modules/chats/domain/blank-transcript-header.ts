import { createDefaultChatGenerationSettings, createDefaultChatWorldNotes } from './chat-records.js';
import type { ChatTranscriptHeader } from './chat-transcript.js';

export function blankTranscriptHeader(): ChatTranscriptHeader {
  return {
    characterId: null,
    characterName: null,
    createdAt: null,
    generationSettings: createDefaultChatGenerationSettings(),
    lorebookIds: [],
    scenarioId: null,
    scenarioName: null,
    storedFields: {},
    storedMetadataFields: {},
    title: null,
    updatedAt: null,
    userName: null,
    worldNotes: createDefaultChatWorldNotes(),
    worldNotesUnreadable: false,
  };
}
