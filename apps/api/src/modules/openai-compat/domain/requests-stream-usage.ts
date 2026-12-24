import {
  type OpenAiChatCompletionRequest,
  OpenAiStreamUsageRequestSchema,
} from './openai-chat-completion-request-schema.js';

export function requestsStreamUsage(request: OpenAiChatCompletionRequest): boolean {
  return OpenAiStreamUsageRequestSchema.safeParse(request).success;
}
