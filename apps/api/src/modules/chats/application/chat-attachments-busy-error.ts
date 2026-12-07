export class ChatAttachmentsBusyError extends Error {
  constructor(
    readonly chatId: string,
    cause: unknown,
  ) {
    super(`Chat attachment folder is held open by another program: ${chatId}`, { cause });
    this.name = 'ChatAttachmentsBusyError';
  }
}
