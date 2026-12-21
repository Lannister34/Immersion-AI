import { randomUUID } from 'node:crypto';

import {
  type UploadChatAttachmentCommand,
  type UploadChatAttachmentResponse,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import { detectImageMimeType, EXTENSION_BY_MIME_TYPE } from '../domain/attachment-image-format.js';
import { ChatNotFoundError, InvalidChatAttachmentError } from '../domain/chat-errors.js';
import { toChatMessageAttachmentDto } from './chat-attachment-dto.js';
import type { ChatAttachmentStore } from './chat-attachment-store.js';
import type { ChatRepository } from './chat-repository.js';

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

  const bytes = Buffer.from(command.contentBase64, 'base64');

  if (bytes.length === 0) {
    throw new InvalidChatAttachmentError('Файл изображения пуст.');
  }

  if (bytes.length > IMAGE_UPLOAD_MAX_BYTES) {
    throw new InvalidChatAttachmentError(`Изображение больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`);
  }

  const mimeType = detectImageMimeType(bytes);

  if (!mimeType || mimeType !== command.mimeType) {
    throw new InvalidChatAttachmentError('Содержимое файла не совпадает с заявленным форматом изображения.');
  }

  const attachmentId = `${randomUUID()}${EXTENSION_BY_MIME_TYPE[mimeType]}`;

  if (!(await chatAttachmentStore.saveAttachment(chatId, attachmentId, bytes))) {
    throw new ChatNotFoundError(chatId);
  }

  return UploadChatAttachmentResponseSchema.parse({
    attachment: toChatMessageAttachmentDto(chatId, { id: attachmentId, mimeType }),
  });
}
