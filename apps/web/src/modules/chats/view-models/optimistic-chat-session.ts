import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';
import { replaceEqualDeep } from '@tanstack/react-query';

export interface OptimisticUserMessageInput {
  attachments?: ChatMessageDto['attachments'];
  content: string;
  createdAt: string;
  id: string;
}

export interface OptimisticChatSessionChange {
  after: ChatSessionDto;
  before: ChatSessionDto;
}

export function appendOptimisticUserMessage(
  session: ChatSessionDto,
  input: OptimisticUserMessageInput,
): ChatSessionDto {
  const message: ChatMessageDto = {
    attachments: input.attachments ?? [],
    id: input.id,
    reasoning: null,
    role: 'user',
    content: input.content,
    createdAt: input.createdAt,
    stoppedAtTokenLimit: false,
  };

  return {
    ...session,
    messages: [...session.messages, message],
  };
}

export function replaceOptimisticMessageContent(
  session: ChatSessionDto,
  messageIndex: number,
  content: string,
): ChatSessionDto {
  const targetIndex = messageIndex - 1;
  if (targetIndex < 0 || targetIndex >= session.messages.length) {
    return session;
  }

  const nextMessages = session.messages.map((message, index) => {
    if (index !== targetIndex) {
      return message;
    }
    return {
      ...message,
      content,
    };
  });

  return {
    ...session,
    messages: nextMessages,
  };
}

export function removeOptimisticMessageAtIndex(session: ChatSessionDto, messageIndex: number): ChatSessionDto {
  if (messageIndex < 1 || messageIndex > session.messages.length) {
    return session;
  }

  return {
    ...session,
    messages: [...session.messages.slice(0, messageIndex - 1), ...session.messages.slice(messageIndex)],
  };
}

function isSameValue(left: unknown, right: unknown): boolean {
  return replaceEqualDeep(left, right) === left;
}

export function revertOptimisticChange(
  current: ChatSessionDto,
  { after, before }: OptimisticChatSessionChange,
): ChatSessionDto {
  const reverted = { ...current };
  const revertField = <Field extends keyof ChatSessionDto>(field: Field): void => {
    if (!isSameValue(before[field], after[field]) && isSameValue(after[field], current[field])) {
      reverted[field] = before[field];
    }
  };
  for (const field of Object.keys(before) as (keyof ChatSessionDto)[]) {
    revertField(field);
  }
  return reverted;
}
