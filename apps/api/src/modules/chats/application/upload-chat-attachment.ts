import { randomUUID } from 'node:crypto';

import {
  type UploadChatAttachmentCommand,
  type UploadChatAttachmentResponse,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import { IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import { decodeImageUpload, type ImageUploadRefusalMessages } from '../../../platform/images/decode-image-upload.js';
import { NEW_IMAGE_FILE_EXTENSION } from '../../../platform/images/image-file-extensions.js';
import { ChatNotFoundError, InvalidChatAttachmentError } from '../domain/chat-errors.js';
import { toChatMessageAttachmentDto } from './chat-attachment-dto.js';
import type { ChatAttachmentStore } from './chat-attachment-store.js';
import type { ChatRepository } from './chat-repository.js';

const ATTACHMENT_REFUSAL_MESSAGES: ImageUploadRefusalMessages = {
  empty: 'Файл изображения пуст.',
  tooLarge: `Изображение больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`,
};

export interface UploadChatAttachmentDependencies {
  readonly chatAttachmentStore: Pick<ChatAttachmentStore, 'saveAttachment'>;
  readonly chatRepository: Pick<ChatRepository, 'chatExists'>;
}

export interface UploadChatAttachmentInput extends UploadChatAttachmentCommand {
  chatId: string;
}

export async function uploadChatAttachment(
  { chatId, ...command }: UploadChatAttachmentInput,
  { chatAttachmentStore, chatRepository }: UploadChatAttachmentDependencies,
): Promise<UploadChatAttachmentResponse> {
  if (!(await chatRepository.chatExists(chatId))) {
    throw new ChatNotFoundError(chatId);
  }

  const image = decodeImageUpload(command, ATTACHMENT_REFUSAL_MESSAGES);

  if (!image.accepted) {
    throw new InvalidChatAttachmentError(image.message);
  }

  const attachmentId = `${randomUUID()}${NEW_IMAGE_FILE_EXTENSION[image.mimeType]}`;

  if (!(await chatAttachmentStore.saveAttachment(chatId, attachmentId, image.bytes))) {
    throw new ChatNotFoundError(chatId);
  }

  return UploadChatAttachmentResponseSchema.parse({
    attachment: toChatMessageAttachmentDto(chatId, { id: attachmentId, mimeType: image.mimeType }),
  });
}
