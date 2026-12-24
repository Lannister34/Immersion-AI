import type { ChatCompletionResponse } from '../../generation/index.js';
import type { OpenAiFinishReason } from '../domain/openai-chat-completion-response-schema.js';

export function resolveFinishReason({
  content,
  finishReason,
}: Pick<ChatCompletionResponse, 'content' | 'finishReason'>): OpenAiFinishReason {
  if (finishReason === 'content_filter' || finishReason === 'length') {
    return finishReason;
  }

  return content ? 'stop' : 'length';
}
