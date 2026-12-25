import { imageMimeTypeOfFileName } from '../../../platform/images/image-file-extensions.js';
import { detectImageMimeType } from '../../../platform/images/image-signatures.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ChatAttachmentStore } from './chat-attachment-store.js';
import type { ChatAttachmentQuery } from './get-chat-attachment.js';

export interface ChatAttachmentDataUrlDependencies {
  readonly chatAttachmentStore: Pick<ChatAttachmentStore, 'readAttachment'>;
  readonly logger: LogPort;
}

export async function readChatAttachmentDataUrl(
  { attachmentId, chatId }: ChatAttachmentQuery,
  { chatAttachmentStore, logger }: ChatAttachmentDataUrlDependencies,
): Promise<string | null> {
  const bytes = await chatAttachmentStore.readAttachment(chatId, attachmentId);

  if (!bytes) {
    logger.warn({ attachmentId, chatId }, 'Chat attachment file is missing; the image is left out of the prompt');
    return null;
  }

  const mimeType = detectImageMimeType(bytes) ?? imageMimeTypeOfFileName(attachmentId);

  if (!mimeType) {
    logger.warn(
      { attachmentId, chatId },
      'Chat attachment is not a recognized image; the image is left out of the prompt',
    );
    return null;
  }

  return `data:${mimeType};base64,${bytes.toString('base64')}`;
}
