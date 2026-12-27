export { toChatMessageAttachmentDto } from './application/chat-attachment-dto.js';
export type { ChatAttachmentStore } from './application/chat-attachment-store.js';
export type {
  ChatFileStatRecord,
  ChatIndexEntryRead,
  ChatSearchTextRecord,
} from './application/chat-read-model.js';
export type { ChatSearchQuery } from './application/chat-search-query.js';
export type { ChatTranscriptStore } from './application/chat-transcript-store.js';
export type {
  RecordModelWorldNotesInput,
  RecordModelWorldNotesOutcome,
} from './application/record-model-world-notes.js';
export { type ChatsModule, createChatsModule } from './chats-module.js';
export { assertTrailingMessages } from './domain/assert-trailing-messages.js';
export { assertTranscriptUnchanged } from './domain/assert-transcript-unchanged.js';
export { attachmentRecordOf } from './domain/attachment-record-of.js';
export { ChatMessageNotFoundError, ChatNotFoundError, ChatTranscriptChangedError } from './domain/chat-errors.js';
export type { ChatSummaryRecord } from './domain/chat-records.js';
export { deriveLastMessagePreview } from './domain/last-message-preview.js';
export type { TranscriptPrecondition } from './domain/transcript-precondition.js';
export { transcriptPreconditionOf } from './domain/transcript-precondition-of.js';
export { FileChatRepository } from './infrastructure/file-chat-repository.js';
export { chatsProblems } from './interface/http/chats-problems.js';
