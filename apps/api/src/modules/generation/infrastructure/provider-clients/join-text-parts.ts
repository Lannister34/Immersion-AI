import type { ChatCompletionMessage } from '../../application/chat-completion-client.js';

export function joinTextParts(parts: ChatCompletionMessage['parts']): string {
  return parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}
