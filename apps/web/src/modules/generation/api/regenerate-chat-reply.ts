import {
  type RegenerateChatReplyCommand,
  RegenerateChatReplyCommandSchema,
  type StartChatReplyGenerationJobResponse,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function regenerateChatReply(
  command: RegenerateChatReplyCommand,
  options?: ApiRequestOptions,
): Promise<StartChatReplyGenerationJobResponse> {
  return apiClient.post(
    '/api/generation/chat-reply-jobs/regenerate',
    command,
    RegenerateChatReplyCommandSchema,
    StartChatReplyGenerationJobResponseSchema,
    options,
  );
}
