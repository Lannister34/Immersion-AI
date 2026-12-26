export interface ChatAttachmentStore {
  chatExists(chatId: string): Promise<boolean>;
  readAttachment(chatId: string, attachmentId: string): Promise<Buffer | null>;
  saveAttachment(chatId: string, attachmentId: string, bytes: Buffer): Promise<boolean>;
}
