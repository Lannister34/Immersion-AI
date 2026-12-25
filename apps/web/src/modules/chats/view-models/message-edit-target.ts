import type { ChatMessageDto } from '@immersion/contracts/chats';

export interface MessageEditTarget {
  readonly baseContent: string;
  readonly messageIndex: number;
  readonly submittedContents: readonly string[];
}

export function startMessageEdit(messageIndex: number, baseContent: string): MessageEditTarget {
  return { baseContent, messageIndex, submittedContents: [] };
}

export function recordSubmittedContent(target: MessageEditTarget, content: string): MessageEditTarget {
  return { ...target, submittedContents: [...target.submittedContents, content] };
}

export function hasSubmittedContent(target: MessageEditTarget | null): boolean {
  return target !== null && target.submittedContents.length > 0;
}

export function isEditTargetIntact(
  messages: readonly Pick<ChatMessageDto, 'content'>[],
  target: MessageEditTarget,
): boolean {
  const message = messages[target.messageIndex - 1];
  return (
    message !== undefined &&
    (message.content === target.baseContent || target.submittedContents.includes(message.content))
  );
}
