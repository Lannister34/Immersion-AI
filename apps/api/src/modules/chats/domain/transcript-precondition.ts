import type { ChatMessageRecord } from './chat-records.js';

export type TranscriptMessageFingerprint = Pick<ChatMessageRecord, 'content' | 'role'>;

export interface TranscriptPrecondition {
  readonly lastMessage: TranscriptMessageFingerprint | null;
  readonly messageCount: number;
}
