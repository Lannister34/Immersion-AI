import type { AppendChatMessageInput } from './chat-records.js';
import type { ChatTranscriptMessage } from './chat-transcript.js';

export function newTranscriptMessage(message: AppendChatMessageInput): ChatTranscriptMessage {
  const isSystem = message.role === 'system';
  const reasoning = message.reasoning?.trim() ? message.reasoning : null;

  return {
    attachments: isSystem ? [] : (message.attachments ?? []),
    content: message.content,
    createdAt: message.createdAt,
    reasoning: isSystem ? null : reasoning,
    role: message.role,
    stoppedAtTokenLimit: !isSystem && message.stoppedAtTokenLimit === true,
    storedExtraFields: {},
    storedFields: null,
  };
}
