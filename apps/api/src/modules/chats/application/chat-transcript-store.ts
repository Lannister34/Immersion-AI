import type { ChatSessionRecord, ChatSummaryRecord } from '../domain/chat-records.js';
import type { TranscriptEdit } from '../domain/chat-transcript.js';
import type { NewChatInput } from '../domain/new-chat-transcript.js';

export interface ChatMutationOptions {
  readonly newAttachmentIds?: readonly string[];
}

export interface ChatExportRecord {
  body: string;
  title: string;
}

export interface ChatTranscriptStore {
  create(chat: NewChatInput): Promise<ChatSummaryRecord>;
  delete(chatId: string): Promise<boolean>;
  fork(sourceChatId: string, derive: TranscriptEdit): Promise<ChatSummaryRecord>;
  mutate(chatId: string, edit: TranscriptEdit, options?: ChatMutationOptions): Promise<ChatSessionRecord>;
  read(chatId: string): Promise<ChatSessionRecord | null>;
  readExport(chatId: string): Promise<ChatExportRecord | null>;
}
