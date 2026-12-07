export interface ChatAttachmentStore {
  readAttachment(chatId: string, attachmentId: string): Promise<Buffer | null>;
  saveAttachment(chatId: string, attachmentId: string, bytes: Buffer): Promise<boolean>;
}
