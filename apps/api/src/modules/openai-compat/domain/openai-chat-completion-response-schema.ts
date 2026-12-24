import { z } from 'zod';

const OpenAiFinishReasonSchema = z.enum(['content_filter', 'length', 'stop']);
export type OpenAiFinishReason = z.infer<typeof OpenAiFinishReasonSchema>;

const OpenAiUsageSchema = z.strictObject({
  completion_tokens: z.number().int().nonnegative(),
  prompt_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
});
export type OpenAiUsage = z.infer<typeof OpenAiUsageSchema>;

export const OpenAiChatCompletionResponseSchema = z.strictObject({
  choices: z.array(
    z.strictObject({
      finish_reason: OpenAiFinishReasonSchema,
      index: z.number().int(),
      message: z.strictObject({
        content: z.string(),
        reasoning_content: z.string().optional(),
        role: z.literal('assistant'),
      }),
    }),
  ),
  created: z.number().int(),
  id: z.string(),
  model: z.string(),
  object: z.literal('chat.completion'),
  usage: OpenAiUsageSchema,
});
export type OpenAiChatCompletionResponse = z.infer<typeof OpenAiChatCompletionResponseSchema>;

const OpenAiChatCompletionDeltaSchema = z.strictObject({
  content: z.string().optional(),
  reasoning_content: z.string().optional(),
  role: z.literal('assistant').optional(),
});
export type OpenAiChatCompletionDelta = z.infer<typeof OpenAiChatCompletionDeltaSchema>;

export const OpenAiChatCompletionChunkSchema = z.strictObject({
  choices: z.array(
    z.strictObject({
      delta: OpenAiChatCompletionDeltaSchema,
      finish_reason: OpenAiFinishReasonSchema.nullable(),
      index: z.number().int(),
    }),
  ),
  created: z.number().int(),
  id: z.string(),
  model: z.string(),
  object: z.literal('chat.completion.chunk'),
  usage: OpenAiUsageSchema.optional(),
});
export type OpenAiChatCompletionChunk = z.infer<typeof OpenAiChatCompletionChunkSchema>;
