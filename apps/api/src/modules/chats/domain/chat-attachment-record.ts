export type ChatAttachmentMimeTypeRecord = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ChatMessageAttachmentRecord {
  id: string;
  mimeType: ChatAttachmentMimeTypeRecord;
}
