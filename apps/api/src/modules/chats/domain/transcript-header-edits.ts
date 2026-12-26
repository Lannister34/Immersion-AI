import { ChatTitleConflictError, ChatWorldNotesUnreadableError } from './chat-errors.js';
import type { ChatGenerationSettingsRecord, ChatSummaryRecord, ChatWorldNotesRecord } from './chat-records.js';
import { projectChatTitle } from './chat-session-projection.js';
import type { ChatTranscript, ChatTranscriptHeader } from './chat-transcript.js';
import type { TranscriptMessageFingerprint } from './transcript-precondition.js';
import { trimmedOrNull } from './trimmed-or-null.js';

export interface ChatTitleChange {
  expectedCurrentTitle?: string;
  title: string;
}

export interface ChatBindingsPatch {
  characterId?: string | null;
  characterName?: string | null;
  scenarioId?: string | null;
  scenarioName?: string | null;
}

export type WorldNotesChange = (
  current: ChatWorldNotesRecord,
  messages: readonly TranscriptMessageFingerprint[],
) => ChatWorldNotesRecord;

export type DerivedHeaderFacts = Pick<ChatSummaryRecord, 'createdAt' | 'title' | 'updatedAt'>;

function withHeader(transcript: ChatTranscript, changes: Partial<ChatTranscriptHeader>): ChatTranscript {
  return { ...transcript, header: { ...transcript.header, ...changes } };
}

export function touchTranscript(transcript: ChatTranscript, updatedAt: string): ChatTranscript {
  return withHeader(transcript, { updatedAt });
}

export function touchChangedTranscript(
  before: ChatTranscript,
  after: ChatTranscript,
  updatedAt: string,
): ChatTranscript {
  return after === before ? before : touchTranscript(after, updatedAt);
}

export function storeDerivedHeaderFacts(transcript: ChatTranscript, derived: DerivedHeaderFacts): ChatTranscript {
  const { createdAt, title, updatedAt } = transcript.header;

  return withHeader(transcript, {
    createdAt: createdAt?.trim() ? createdAt : derived.createdAt,
    title: title ?? derived.title.trim(),
    updatedAt: updatedAt?.trim() ? updatedAt : derived.updatedAt,
  });
}

export function renameTranscript(
  transcript: ChatTranscript,
  { expectedCurrentTitle, title }: ChatTitleChange,
): ChatTranscript {
  if (expectedCurrentTitle !== undefined && projectChatTitle(transcript) !== expectedCurrentTitle) {
    throw new ChatTitleConflictError(transcript.chatId);
  }

  return withHeader(transcript, { title: title.trim() });
}

export function rebindTranscript(transcript: ChatTranscript, patch: ChatBindingsPatch): ChatTranscript {
  const {
    characterId = transcript.header.characterId,
    characterName = transcript.header.characterName,
    scenarioId = transcript.header.scenarioId,
    scenarioName = transcript.header.scenarioName,
  } = patch;

  return withHeader(transcript, {
    characterId: trimmedOrNull(characterId),
    characterName: trimmedOrNull(characterName),
    scenarioId: trimmedOrNull(scenarioId),
    scenarioName: trimmedOrNull(scenarioName),
  });
}

export function setTranscriptLorebooks(transcript: ChatTranscript, lorebookIds: readonly string[]): ChatTranscript {
  return withHeader(transcript, { lorebookIds: [...lorebookIds] });
}

export function setTranscriptGenerationSettings(
  transcript: ChatTranscript,
  generationSettings: ChatGenerationSettingsRecord,
): ChatTranscript {
  return withHeader(transcript, { generationSettings });
}

export function changeTranscriptWorldNotes(transcript: ChatTranscript, change: WorldNotesChange): ChatTranscript {
  const { worldNotes, worldNotesUnreadable } = transcript.header;

  if (worldNotesUnreadable) {
    throw new ChatWorldNotesUnreadableError(transcript.chatId);
  }

  const changed = change(worldNotes, transcript.messages);

  return changed === worldNotes ? transcript : withHeader(transcript, { worldNotes: changed });
}
