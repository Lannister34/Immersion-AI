import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';

import { type TranscriptPrecondition, transcriptPreconditionOf } from '../../chats/index.js';
import { NoAssistantMessageToRegenerateError } from './generation-errors.js';

export interface ChatReplyRegenerationPlan {
  readonly droppedMessages: readonly ChatMessageDto[];
  readonly expected: TranscriptPrecondition;
  readonly keptMessageCount: number;
  readonly userMessage: ChatMessageDto;
}

export function planChatReplyRegeneration(session: ChatSessionDto): ChatReplyRegenerationPlan {
  const { messages } = session;
  let keptMessageCount = messages.length;

  while (keptMessageCount > 0 && messages[keptMessageCount - 1]?.role === 'assistant') {
    keptMessageCount -= 1;
  }

  const userMessage = messages[keptMessageCount - 1];

  if (keptMessageCount === messages.length || userMessage?.role !== 'user') {
    throw new NoAssistantMessageToRegenerateError(session.chat.id);
  }

  return {
    droppedMessages: messages.slice(keptMessageCount),
    expected: transcriptPreconditionOf(messages),
    keptMessageCount,
    userMessage,
  };
}
