import { ChatTranscriptChangedError } from '../domain/chat-errors.js';
import type { TranscriptMessageFingerprint, TranscriptPrecondition } from './transcript-precondition.js';

export function assertTranscriptUnchanged(
  chatId: string,
  messages: readonly TranscriptMessageFingerprint[],
  expected: TranscriptPrecondition,
): void {
  const lastMessage = messages.at(-1) ?? null;
  const lastMessageUnchanged =
    lastMessage === null || expected.lastMessage === null
      ? lastMessage === expected.lastMessage
      : lastMessage.role === expected.lastMessage.role && lastMessage.content === expected.lastMessage.content;

  if (messages.length !== expected.messageCount || !lastMessageUnchanged) {
    throw new ChatTranscriptChangedError(chatId);
  }
}
