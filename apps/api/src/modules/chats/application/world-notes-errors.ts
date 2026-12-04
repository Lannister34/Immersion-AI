export class ChatWorldNotesUnreadableError extends Error {
  constructor(readonly chatId: string) {
    super(`Stored world notes of chat ${chatId} do not match their schema; refusing to overwrite them`);
    this.name = 'ChatWorldNotesUnreadableError';
  }
}
