import { ChatTranscriptChangedError } from '../domain/chat-errors.js';
import type { TranscriptMessageFingerprint } from './transcript-precondition.js';

export function assertTrailingMessages(
  chatId: string,
  messages: readonly TranscriptMessageFingerprint[],
  expectedTrailing: readonly TranscriptMessageFingerprint[],
): void {
  const trailing = messages.slice(messages.length - expectedTrailing.length);
  const matches =
    expectedTrailing.length <= messages.length &&
    trailing.every(
      (message, index) =>
        message.role === expectedTrailing[index]?.role && message.content === expectedTrailing[index]?.content,
    );

  if (!matches) {
    throw new ChatTranscriptChangedError(chatId);
  }
}
