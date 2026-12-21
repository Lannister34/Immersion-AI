import type { ChatAttachmentMimeTypeRecord, ChatMessageAttachmentRecord } from './chat-attachment-record.js';
import { ChatAttachmentNotFoundError } from './chat-errors.js';

export const EXTENSION_BY_MIME_TYPE: Record<ChatAttachmentMimeTypeRecord, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const MIME_TYPE_BY_EXTENSION: Record<string, ChatAttachmentMimeTypeRecord> = {
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function detectImageMimeType(bytes: Buffer): ChatAttachmentMimeTypeRecord | null {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return 'image/png';
  }

  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') {
    return 'image/jpeg';
  }

  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

export function mimeTypeOfAttachmentId(attachmentId: string): ChatAttachmentMimeTypeRecord | null {
  const dotIndex = attachmentId.lastIndexOf('.');

  return dotIndex === -1 ? null : (MIME_TYPE_BY_EXTENSION[attachmentId.slice(dotIndex).toLowerCase()] ?? null);
}

export function attachmentRecordOf(attachmentId: string): ChatMessageAttachmentRecord {
  const mimeType = mimeTypeOfAttachmentId(attachmentId);

  if (!mimeType) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  return { id: attachmentId, mimeType };
}
