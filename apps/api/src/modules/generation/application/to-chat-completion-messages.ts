import type { ChatReplyPromptMessage } from '../../prompting/index.js';
import type { ChatCompletionMessage } from './chat-completion-client.js';

export function toChatCompletionMessages(messages: readonly ChatReplyPromptMessage[]): ChatCompletionMessage[] {
  return messages.map(
    ({ content, images = [], role }): ChatCompletionMessage => ({
      parts: [...images.map((url) => ({ type: 'image' as const, url })), { text: content, type: 'text' }],
      role,
    }),
  );
}
