import type { ChatCompletionMessagePart } from './chat-completion-client.js';

export function carriesContent(part: ChatCompletionMessagePart): boolean {
  return part.type === 'image' || part.text.trim().length > 0;
}
