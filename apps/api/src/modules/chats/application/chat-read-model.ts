import type { MalformedChatFileReason } from '../domain/chat-errors.js';
import type { ChatSummaryRecord } from '../domain/chat-records.js';

export interface ChatFileStatRecord {
  chatId: string;
  fileMtimeMs: number;
  fileSize: number;
}

export interface ChatSearchTextRecord {
  characterNameLower: string | null;
  messageTextsLower: string[];
  titleLower: string;
}

export interface ChatSummaryWithSearchText {
  searchText: ChatSearchTextRecord;
  summary: ChatSummaryRecord;
}

export type ChatIndexEntryRead =
  | { readonly kind: 'entry'; readonly entry: ChatSummaryWithSearchText }
  | { readonly kind: 'missing' }
  | { readonly kind: 'malformed'; readonly reason: MalformedChatFileReason; readonly lineNumber: number | null };
