import { z } from 'zod';

import { ReplyTokenLimitSchema } from '../fields/reply-token-limit.js';

export const ContextTrimStrategySchema = z.enum(['trim_middle', 'trim_start']);
export type ContextTrimStrategy = z.infer<typeof ContextTrimStrategySchema>;

export const SamplingParameterSchemas = {
  contextTrimStrategy: ContextTrimStrategySchema,
  maxContextLength: z.number().int().nonnegative().max(10_000_000),
  maxTokens: ReplyTokenLimitSchema,
  minP: z.number().nonnegative().max(1),
  presencePenalty: z.number().min(-5).max(5),
  repeatPenalty: z.number().nonnegative().max(10),
  repeatPenaltyRange: z.number().int().nonnegative().max(10_000_000),
  temperature: z.number().nonnegative().max(10),
  topK: z.number().int().nonnegative().max(10_000),
  topP: z.number().nonnegative().max(1),
};

export const SamplingParametersSchema = z.object(SamplingParameterSchemas);
export type SamplingParameters = z.infer<typeof SamplingParametersSchema>;

export const SamplingParameterKeySchema = SamplingParametersSchema.keyof();
export type SamplingParameterKey = z.infer<typeof SamplingParameterKeySchema>;

export const SamplingOverridesSchema = z.object({
  contextTrimStrategy: SamplingParameterSchemas.contextTrimStrategy.nullable(),
  maxContextLength: SamplingParameterSchemas.maxContextLength.nullable(),
  maxTokens: SamplingParameterSchemas.maxTokens.nullable(),
  minP: SamplingParameterSchemas.minP.nullable(),
  presencePenalty: SamplingParameterSchemas.presencePenalty.nullable(),
  repeatPenalty: SamplingParameterSchemas.repeatPenalty.nullable(),
  repeatPenaltyRange: SamplingParameterSchemas.repeatPenaltyRange.nullable(),
  temperature: SamplingParameterSchemas.temperature.nullable(),
  topK: SamplingParameterSchemas.topK.nullable(),
  topP: SamplingParameterSchemas.topP.nullable(),
} satisfies Record<SamplingParameterKey, z.ZodType>);
export type SamplingOverrides = z.infer<typeof SamplingOverridesSchema>;

export const SamplingOverrideFlagsSchema = z.record(SamplingParameterKeySchema, z.boolean());
export type SamplingOverrideFlags = z.infer<typeof SamplingOverrideFlagsSchema>;

export const ProviderSamplingParametersSchema = SamplingParametersSchema.omit({
  contextTrimStrategy: true,
  maxContextLength: true,
  maxTokens: true,
});
export type ProviderSamplingParameters = z.infer<typeof ProviderSamplingParametersSchema>;

export const DEFAULT_SAMPLING_PARAMETERS = {
  contextTrimStrategy: 'trim_middle',
  maxContextLength: 8192,
  maxTokens: 'unlimited',
  minP: 0.02,
  presencePenalty: 0,
  repeatPenalty: 1.05,
  repeatPenaltyRange: 2048,
  temperature: 1,
  topK: 0,
  topP: 1,
} satisfies SamplingParameters;
