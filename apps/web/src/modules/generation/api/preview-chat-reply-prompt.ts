import {
  type ChatReplyPromptPreviewCommand,
  ChatReplyPromptPreviewCommandSchema,
  type ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function previewChatReplyPrompt(
  command: ChatReplyPromptPreviewCommand,
  options?: ApiRequestOptions,
): Promise<ChatReplyPromptPreviewResponse> {
  return apiClient.post(
    '/api/generation/chat-reply-preview',
    command,
    ChatReplyPromptPreviewCommandSchema,
    ChatReplyPromptPreviewResponseSchema,
    options,
  );
}
