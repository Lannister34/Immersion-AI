import { imageMimeTypeOfFileName } from '../../../platform/images/image-file-extensions.js';
import type { ChatMessageAttachmentRecord } from './chat-attachment-record.js';
import { ChatAttachmentNotFoundError } from './chat-errors.js';

export function attachmentRecordOf(attachmentId: string): ChatMessageAttachmentRecord {
  const mimeType = imageMimeTypeOfFileName(attachmentId);

  if (!mimeType) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  return { id: attachmentId, mimeType };
}
