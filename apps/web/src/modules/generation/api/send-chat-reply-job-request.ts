import type { StartChatReplyGenerationJobResponse } from '@immersion/contracts/generation';

import type { ChatReplyJobRequest } from './chat-reply-job-request';
import { regenerateChatReply } from './regenerate-chat-reply';
import { startChatReplyGenerationJob } from './start-chat-reply-generation-job';

export function sendChatReplyJobRequest(
  chatId: string,
  request: ChatReplyJobRequest,
): Promise<StartChatReplyGenerationJobResponse> {
  switch (request.kind) {
    case 'regenerate':
      return regenerateChatReply({ chatId });
    case 'answer':
    case 'continue':
      return startChatReplyGenerationJob({ chatId, mode: request.kind });
    case 'reply':
      return startChatReplyGenerationJob({
        ...(request.attachments.length > 0
          ? { attachmentIds: request.attachments.map((attachment) => attachment.id) }
          : {}),
        chatId,
        message: request.message,
        mode: 'reply',
      });
  }
}
