import type { TranscriptMessageFingerprint, TranscriptPrecondition } from './transcript-precondition.js';

export function transcriptPreconditionOf(messages: readonly TranscriptMessageFingerprint[]): TranscriptPrecondition {
  const lastMessage = messages.at(-1);

  return {
    lastMessage: lastMessage ? { content: lastMessage.content, role: lastMessage.role } : null,
    messageCount: messages.length,
  };
}
