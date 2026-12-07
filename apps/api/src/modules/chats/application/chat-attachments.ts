import { randomUUID } from 'node:crypto';

import {
  type ChatMessageAttachmentDto,
  type UploadChatAttachmentCommand,
  type UploadChatAttachmentResponse,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import type { LogPort } from '../../../platform/logging/log-port.js';
import { ChatNotFoundError } from './append-chat-messages.js';
import type { ChatAttachmentStore } from './chat-attachment-store.js';
import type { ChatAttachmentMimeTypeRecord, ChatMessageAttachmentRecord } from './chat-records.js';
import type { ChatRepository } from './chat-repository.js';

const EXTENSION_BY_MIME_TYPE: Record<ChatAttachmentMimeTypeRecord, string> = {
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

export class InvalidChatAttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChatAttachmentError';
  }
}

export class ChatAttachmentNotFoundError extends Error {
  constructor(attachmentId: string) {
    super(`Chat attachment not found: ${attachmentId}`);
    this.name = 'ChatAttachmentNotFoundError';
  }
}

export function chatAttachmentUrl(chatId: string, attachmentId: string): string {
  return `/api/chats/${encodeURIComponent(chatId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function toChatMessageAttachmentDto(
  chatId: string,
  attachment: ChatMessageAttachmentRecord,
): ChatMessageAttachmentDto {
  return {
    id: attachment.id,
    mimeType: attachment.mimeType,
    url: chatAttachmentUrl(chatId, attachment.id),
  };
}

function detectImageMimeType(bytes: Buffer): ChatAttachmentMimeTypeRecord | null {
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

export interface ChatAttachmentReaderDependencies {
  readonly chatAttachmentStore: Pick<ChatAttachmentStore, 'readAttachment'>;
}

export interface ChatAttachmentDataUrlDependencies extends ChatAttachmentReaderDependencies {
  readonly logger: LogPort;
}

export interface UploadChatAttachmentDependencies {
  readonly chatAttachmentStore: Pick<ChatAttachmentStore, 'saveAttachment'>;
  readonly chatRepository: Pick<ChatRepository, 'chatExists'>;
}

export interface UploadChatAttachmentInput extends UploadChatAttachmentCommand {
  chatId: string;
}

export interface ChatAttachmentQuery {
  attachmentId: string;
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

export interface ChatAttachmentPayload {
  body: Buffer;
  contentType: ChatAttachmentMimeTypeRecord;
}

function mimeTypeOfAttachmentId(attachmentId: string): ChatAttachmentMimeTypeRecord | null {
  const dotIndex = attachmentId.lastIndexOf('.');

  return dotIndex === -1 ? null : (MIME_TYPE_BY_EXTENSION[attachmentId.slice(dotIndex).toLowerCase()] ?? null);
}

export async function getChatAttachment(
  { attachmentId, chatId }: ChatAttachmentQuery,
  { chatAttachmentStore }: ChatAttachmentReaderDependencies,
): Promise<ChatAttachmentPayload> {
  const bytes = await chatAttachmentStore.readAttachment(chatId, attachmentId);

  if (!bytes) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  const contentType = detectImageMimeType(bytes) ?? mimeTypeOfAttachmentId(attachmentId);

  if (!contentType) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  return { body: bytes, contentType };
}

export function attachmentRecordOf(attachmentId: string): ChatMessageAttachmentRecord {
  const mimeType = mimeTypeOfAttachmentId(attachmentId);

  if (!mimeType) {
    throw new ChatAttachmentNotFoundError(attachmentId);
  }

  return { id: attachmentId, mimeType };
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

  const mimeType = detectImageMimeType(bytes) ?? mimeTypeOfAttachmentId(attachmentId);

  return mimeType ? `data:${mimeType};base64,${bytes.toString('base64')}` : null;
}
