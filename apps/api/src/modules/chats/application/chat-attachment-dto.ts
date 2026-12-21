import type { ChatMessageAttachmentDto } from '@immersion/contracts/chats';

import type { ChatMessageAttachmentRecord } from '../domain/chat-attachment-record.js';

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
