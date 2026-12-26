import type { ChatReplyPromptMessage } from '../../prompting/index.js';
import { carriesContent } from './carries-content.js';
import type { ChatCompletionMessage, ChatCompletionMessagePart } from './chat-completion-client.js';

type PromptImageUrls = ReadonlyMap<string, string | null>;

function toImageParts(attachmentIds: readonly string[], imageUrls: PromptImageUrls): ChatCompletionMessagePart[] {
  return attachmentIds.flatMap((attachmentId) => {
    const url = imageUrls.get(attachmentId);

    return url ? [{ type: 'image' as const, url }] : [];
  });
}

export function toChatCompletionMessages(
  messages: readonly ChatReplyPromptMessage[],
  imageUrls: PromptImageUrls,
): ChatCompletionMessage[] {
  return messages
    .map(
      ({ attachmentIds = [], content, role }): ChatCompletionMessage => ({
        parts: [...toImageParts(attachmentIds, imageUrls), { text: content, type: 'text' }],
        role,
      }),
    )
    .filter(({ parts }) => parts.some(carriesContent));
}
