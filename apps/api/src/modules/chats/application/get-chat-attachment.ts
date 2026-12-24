import type { ImageMimeType } from '@immersion/contracts/fields';

import { imageMimeTypeOfFileName } from '../../../platform/images/image-file-extensions.js';
import { detectImageMimeType } from '../../../platform/images/image-signatures.js';
import { ChatAttachmentNotFoundError } from '../domain/chat-errors.js';
import type { ChatAttachmentStore } from './chat-attachment-store.js';

export interface ChatAttachmentReaderDependencies {
  readonly chatAttachmentStore: Pick<ChatAttachmentStore, 'readAttachment'>;
}

export interface ChatAttachmentQuery {
  attachmentId: string;
  chatId: string;
}

export interface ChatAttachmentPayload {
  body: Buffer;
  contentType: ImageMimeType;
}

export async function getChatAttachment(
  { attachmentId, chatId }: ChatAttachmentQuery,
  { chatAttachmentStore }: ChatAttachmentReaderDependencies,
): Promise<ChatAttachmentPayload> {
  const bytes = await chatAttachmentStore.readAttachment(chatId, attachmentId);

  if (!bytes) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  const contentType = detectImageMimeType(bytes) ?? imageMimeTypeOfFileName(attachmentId);

  if (!contentType) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  return { body: bytes, contentType };
}
