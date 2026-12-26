import type { ChatSessionRecord } from '../domain/chat-records.js';
import { deriveLastMessagePreview } from '../domain/last-message-preview.js';
import { reconcileWorldNotesWithTranscript } from '../domain/world-notes-rollback.js';

export function chatSessionPrefixOf(session: ChatSessionRecord, keptMessageCount: number): ChatSessionRecord {
  const messages = session.messages.slice(0, keptMessageCount);

  return {
    ...session,
    chat: {
      ...session.chat,
      lastMessagePreview: deriveLastMessagePreview(messages.at(-1)?.content),
      messageCount: messages.length,
    },
    messages,
    worldNotes: reconcileWorldNotesWithTranscript(session.worldNotes, messages),
  };
}
