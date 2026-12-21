import { CHAT_IMPORT_MAX_MEGABYTES } from '@immersion/contracts/fields';

export class ChatNotFoundError extends Error {
  constructor(chatId: string) {
    super(`Chat session not found: ${chatId}`);
    this.name = 'ChatNotFoundError';
  }
}

export class ChatMessageNotFoundError extends Error {
  constructor(chatId: string, messageIndex: number) {
    super(`Chat message not found: ${chatId}#${messageIndex}`);
    this.name = 'ChatMessageNotFoundError';
  }
}

export class ChatTranscriptChangedError extends Error {
  constructor(readonly chatId: string) {
    super(`Chat transcript changed since it was read: ${chatId}`);
    this.name = 'ChatTranscriptChangedError';
  }
}

export class ChatWorldNotesConflictError extends Error {
  constructor(
    readonly chatId: string,
    readonly expectedRevision: number,
    readonly currentRevision: number,
  ) {
    super(`Chat world notes changed since revision ${expectedRevision} (now ${currentRevision}): ${chatId}`);
    this.name = 'ChatWorldNotesConflictError';
  }
}

export class ChatTitleConflictError extends Error {
  constructor(readonly chatId: string) {
    super(`Chat title was changed concurrently: ${chatId}`);
    this.name = 'ChatTitleConflictError';
  }
}

export class ChatWorldNotesUnreadableError extends Error {
  constructor(readonly chatId: string) {
    super(`Stored world notes of chat ${chatId} do not match their schema; refusing to overwrite them`);
    this.name = 'ChatWorldNotesUnreadableError';
  }
}

export class InvalidChatAttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChatAttachmentError';
  }
}

export class ChatAttachmentNotFoundError extends Error {
  constructor(attachmentId: string) {
    super(`Chat attachment not found: ${attachmentId}`);
    this.name = 'ChatAttachmentNotFoundError';
  }
}

export class ChatAttachmentsBusyError extends Error {
  constructor(
    readonly chatId: string,
    cause: unknown,
  ) {
    super(`Chat attachment folder is held open by another program: ${chatId}`, { cause });
    this.name = 'ChatAttachmentsBusyError';
  }
}

export class InvalidChatFileError extends Error {
  constructor() {
    super('В загруженном файле не нашлось ни одного сообщения чата.');
    this.name = 'InvalidChatFileError';
  }
}

export class ChatFileTooLargeError extends Error {
  constructor() {
    super(`Файл чата больше ${CHAT_IMPORT_MAX_MEGABYTES} МБ.`);
    this.name = 'ChatFileTooLargeError';
  }
}

export class InvalidChatGenerationSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChatGenerationSettingsError';
  }
}

export type MalformedChatFileReason = 'empty-file' | 'header-outside-first-line' | 'invalid-json' | 'not-an-object';

export class MalformedChatFileError extends Error {
  constructor(
    readonly chatId: string,
    readonly reason: MalformedChatFileReason,
    readonly lineNumber: number | null,
  ) {
    super(`Malformed chat file ${chatId}: ${reason}${lineNumber === null ? '' : ` at line ${lineNumber}`}`);
    this.name = 'MalformedChatFileError';
  }
}
