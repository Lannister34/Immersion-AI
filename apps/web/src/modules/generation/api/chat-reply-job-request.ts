import type { ChatMessageAttachmentDto } from '@immersion/contracts/chats';

export interface SendMessageRequest {
  attachments: readonly ChatMessageAttachmentDto[];
  kind: 'reply';
  message: string;
}

export interface TranscriptReplyRequest {
  kind: 'answer' | 'continue' | 'regenerate';
}

export type ChatReplyJobRequest = SendMessageRequest | TranscriptReplyRequest;
