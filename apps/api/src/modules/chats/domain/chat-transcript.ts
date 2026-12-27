import type { ChatMessageAttachmentRecord } from './chat-attachment-record.js';
import type { ChatGenerationSettingsRecord, ChatMessageRoleRecord, ChatWorldNotesRecord } from './chat-records.js';

export type StoredFields = Readonly<Record<string, unknown>>;

export interface ChatTranscriptHeader {
  readonly characterId: string | null;
  readonly characterName: string | null;
  readonly createdAt: string | null;
  readonly generationSettings: ChatGenerationSettingsRecord;
  readonly lorebookIds: readonly string[];
  readonly scenarioId: string | null;
  readonly scenarioName: string | null;
  readonly storedFields: StoredFields;
  readonly storedMetadataFields: StoredFields;
  readonly title: string | null;
  readonly updatedAt: string | null;
  readonly userName: string | null;
  readonly worldNotes: ChatWorldNotesRecord;
  readonly worldNotesUnreadable: boolean;
}

export interface ChatTranscriptMessage {
  readonly attachments: readonly ChatMessageAttachmentRecord[];
  readonly content: string;
  readonly createdAt: string | null;
  readonly reasoning: string | null;
  readonly role: ChatMessageRoleRecord;
  readonly stoppedAtTokenLimit: boolean;
  readonly storedExtraFields: StoredFields | null;
  readonly storedFields: StoredFields | null;
}

export interface ChatTranscript {
  readonly chatId: string;
  readonly header: ChatTranscriptHeader;
  readonly messages: readonly ChatTranscriptMessage[];
}

export type TranscriptEdit = (transcript: ChatTranscript) => ChatTranscript;
