import {
  type StartChatReplyGenerationCommand,
  StartChatReplyGenerationCommandSchema,
  type StartChatReplyGenerationJobResponse,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function startChatReplyGenerationJob(
  command: StartChatReplyGenerationCommand,
  options?: ApiRequestOptions,
): Promise<StartChatReplyGenerationJobResponse> {
  return apiClient.post(
    '/api/generation/chat-reply-jobs',
    command,
    StartChatReplyGenerationCommandSchema,
    StartChatReplyGenerationJobResponseSchema,
    options,
  );
}
