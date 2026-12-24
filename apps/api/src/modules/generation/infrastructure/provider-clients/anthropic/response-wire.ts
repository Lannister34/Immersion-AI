import { z } from 'zod';

const AnthropicContentBlockSchema = z.object({
  text: z.string().optional(),
  thinking: z.string().optional(),
  type: z.string(),
});

const AnthropicInputUsageSchema = z.object({
  cache_creation_input_tokens: z.number().int().nonnegative().nullable().optional(),
  cache_read_input_tokens: z.number().int().nonnegative().nullable().optional(),
  input_tokens: z.number().int().nonnegative(),
});

export type AnthropicInputUsage = z.infer<typeof AnthropicInputUsageSchema>;

const AnthropicOutputUsageSchema = z.object({
  output_tokens: z.number().int().nonnegative(),
});

export const AnthropicMessageResponseSchema = z.object({
  content: z.array(AnthropicContentBlockSchema),
  stop_reason: z.string().nullable().optional(),
  usage: AnthropicInputUsageSchema.extend(AnthropicOutputUsageSchema.shape).optional().catch(undefined),
});

export type AnthropicMessageResponse = z.infer<typeof AnthropicMessageResponseSchema>;

export const AnthropicStreamEventSchema = z.object({
  delta: z
    .object({
      stop_reason: z.string().nullable().optional(),
      text: z.string().optional(),
      thinking: z.string().optional(),
      type: z.string().optional(),
    })
    .optional(),
  error: z.object({ message: z.string().optional() }).optional(),
  message: z.object({ usage: AnthropicInputUsageSchema }).optional().catch(undefined),
  type: z.string(),
  usage: AnthropicOutputUsageSchema.optional().catch(undefined),
});

export type AnthropicStreamEvent = z.infer<typeof AnthropicStreamEventSchema>;

export const AnthropicModelInfoSchema = z.object({
  max_tokens: z.number().int().positive().optional(),
});
