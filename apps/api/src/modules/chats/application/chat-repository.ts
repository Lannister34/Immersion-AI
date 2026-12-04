import type { ChatFileStatRecord, ChatSummaryWithSearchText } from './chat-read-model.js';
import type {
  AppendChatMessageInput,
  ChatGenerationSettingsRecord,
  ChatMessageRecord,
  ChatSessionRecord,
  ChatSummaryRecord,
  ChatWorldNotesRecord,
  CreateGenericChatInput,
} from './chat-records.js';

export interface ForkGenericChatInput {
  createdAt: string;
  newChatId: string;
  sourceChatId: string;
  throughIndex: number;
  title: string;
}

export interface ListGenericChatsOptions {
  searchText?: string;
}

export interface AppendGenericChatMessagesOptions {
  requireEmptyTranscript?: boolean;
}

export interface AppendContinuationToLastAssistantMessageInput {
  continuation: string;
  expectedContentPrefix: string;
  expectedMessageIndex: number;
  stoppedAtTokenLimit: boolean;
  updatedAt: string;
}

export interface TruncateGenericChatMessagesOptions {
  expectedRemovedMessages?: ReadonlyArray<Pick<ChatMessageRecord, 'content' | 'role'>>;
}

export interface UpdateGenericChatGenerationSettingsOptions {
  assertWritable?: (current: ChatGenerationSettingsRecord) => void;
}

export interface UpdateGenericChatTitleOptions {
  expectedCurrentTitle?: string;
}

export type WorldNotesTransform = (
  current: ChatWorldNotesRecord,
  messages: readonly ChatMessageRecord[],
) => ChatWorldNotesRecord;

export interface ChatExportRecord {
  body: string;
  title: string;
}

export interface GenericChatBindingsUpdate {
  characterId?: string | null;
  characterName?: string | null;
  scenarioId?: string | null;
  scenarioName?: string | null;
}

export interface ChatRepository {
  appendContinuationToLastAssistantMessage(
    chatId: string,
    input: AppendContinuationToLastAssistantMessageInput,
  ): Promise<ChatSessionRecord | null>;
  appendGenericChatMessages(
    chatId: string,
    messages: AppendChatMessageInput[],
    options?: AppendGenericChatMessagesOptions,
  ): Promise<ChatSessionRecord | null>;
  createGenericChat(input: CreateGenericChatInput): Promise<ChatSummaryRecord>;
  deleteGenericChat(chatId: string): Promise<boolean>;
  deleteGenericChatMessage(chatId: string, messageIndex: number, updatedAt: string): Promise<ChatSessionRecord | null>;
  forkGenericChat(input: ForkGenericChatInput): Promise<ChatSummaryRecord | null>;
  getGenericChatSession(chatId: string): Promise<ChatSessionRecord | null>;
  listChatFileStats(): Promise<ChatFileStatRecord[]>;
  listGenericChats(options?: ListGenericChatsOptions): Promise<ChatSummaryRecord[]>;
  readChatAttachment(chatId: string, attachmentId: string): Promise<Buffer | null>;
  readChatExport(chatId: string): Promise<ChatExportRecord | null>;
  readChatSummaryWithSearchText(chatId: string): Promise<ChatSummaryWithSearchText | null>;
  truncateGenericChatMessagesFromIndex(
    chatId: string,
    fromIndex: number,
    updatedAt: string,
    options?: TruncateGenericChatMessagesOptions,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatBindings(
    chatId: string,
    bindings: GenericChatBindingsUpdate,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatGenerationSettings(
    chatId: string,
    settings: ChatGenerationSettingsRecord,
    updatedAt: string,
    options?: UpdateGenericChatGenerationSettingsOptions,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatLorebooks(
    chatId: string,
    lorebookIds: string[],
    updatedAt: string,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatWorldNotes(
    chatId: string,
    transform: WorldNotesTransform,
    chatUpdatedAt: string | null,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatMessage(
    chatId: string,
    messageIndex: number,
    content: string,
    updatedAt: string,
  ): Promise<ChatSessionRecord | null>;
  updateGenericChatTitle(
    chatId: string,
    title: string,
    updatedAt: string,
    options?: UpdateGenericChatTitleOptions,
  ): Promise<ChatSessionRecord | null>;
  writeChatAttachment(chatId: string, attachmentId: string, bytes: Buffer): Promise<void>;
}
