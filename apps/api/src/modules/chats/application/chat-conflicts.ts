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
