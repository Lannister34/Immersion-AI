import { mapWithConcurrency } from '../../../platform/concurrency/map-with-concurrency.js';
import type { ChatReplyPromptMessage } from '../../prompting/index.js';
import type { ChatCompletionMessage } from './chat-completion-client.js';
import type { ChatSessionPort, GenerationOptions } from './generation-ports.js';
import { toChatCompletionMessages } from './to-chat-completion-messages.js';

const MAX_PARALLEL_IMAGE_READS = 4;

export async function attachPromptImages(
  chatId: string,
  messages: readonly ChatReplyPromptMessage[],
  chats: Pick<ChatSessionPort, 'readChatAttachmentDataUrl'>,
  { signal }: GenerationOptions = {},
): Promise<ChatCompletionMessage[]> {
  const attachmentIds = [...new Set(messages.flatMap((message) => message.attachmentIds ?? []))];
  const images = await mapWithConcurrency(
    attachmentIds,
    MAX_PARALLEL_IMAGE_READS,
    async (attachmentId): Promise<[string, string | null]> => [
      attachmentId,
      await chats.readChatAttachmentDataUrl(chatId, attachmentId),
    ],
    { signal },
  );
  signal?.throwIfAborted();

  return toChatCompletionMessages(messages, new Map(images));
}
