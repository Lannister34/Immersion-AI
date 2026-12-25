import { z } from 'zod';

const OpenAiUsageSchema = z.object({
  completion_tokens: z.number().int().nonnegative(),
  prompt_tokens: z.number().int().nonnegative(),
});

export type OpenAiUsage = z.infer<typeof OpenAiUsageSchema>;

const ReportedOpenAiUsageSchema = OpenAiUsageSchema.optional().catch(undefined);

export const OpenAiStreamChunkSchema = z.object({
  choices: z.array(
    z.object({
      delta: z
        .object({
          content: z.string().nullable().optional(),
          reasoning: z.string().nullable().optional(),
          reasoning_content: z.string().nullable().optional(),
        })
        .optional(),
      finish_reason: z.string().nullable().optional(),
    }),
  ),
  usage: ReportedOpenAiUsageSchema,
});

export const OpenAiStreamErrorSchema = z.object({
  error: z.union([z.string(), z.object({ message: z.string().optional() })]),
});

export const LlamaServerStreamErrorFieldSchema = z.object({ message: z.string() });

export const OpenAiChatCompletionReplySchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable().optional(),
          reasoning: z.string().nullable().optional(),
          reasoning_content: z.string().nullable().optional(),
        }),
      }),
    )
    .min(1),
  usage: ReportedOpenAiUsageSchema,
});

export type OpenAiChatCompletionReply = z.infer<typeof OpenAiChatCompletionReplySchema>;
