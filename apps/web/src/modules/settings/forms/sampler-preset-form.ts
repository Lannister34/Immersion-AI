import { type ReplyTokenLimit, ReplyTokenLimitSchema, UNLIMITED_REPLY_TOKENS } from '@immersion/contracts/fields';
import {
  type ContextTrimStrategy,
  ContextTrimStrategySchema,
  type SamplerPresetInput,
  SamplerPresetInputSchema,
} from '@immersion/contracts/settings';
import { z } from 'zod';

import { decimalTextSchema } from '../../../shared/forms/decimal-text';
import type { SamplerNumberKey } from '../view-models/preset-number-fields';

export interface ReplyLimitFormValue {
  limit: string;
  unlimited: boolean;
}

export type SamplerPresetFormValues = {
  contextTrimStrategy: ContextTrimStrategy;
  maxTokens: ReplyLimitFormValue;
  name: string;
} & Record<SamplerNumberKey, string>;

const PRESET_FIELDS = SamplerPresetInputSchema.shape;

const replyLimitFormSchema = z
  .discriminatedUnion('unlimited', [
    z.object({ limit: z.string(), unlimited: z.literal(true) }),
    z.object({ limit: decimalTextSchema(ReplyTokenLimitSchema.options[0]), unlimited: z.literal(false) }),
  ])
  .transform((value): ReplyTokenLimit => (value.unlimited ? UNLIMITED_REPLY_TOKENS : value.limit));

export const samplerPresetFormSchema: z.ZodType<SamplerPresetInput, SamplerPresetFormValues> = z.object({
  contextTrimStrategy: ContextTrimStrategySchema,
  maxContextLength: decimalTextSchema(PRESET_FIELDS.maxContextLength),
  maxTokens: replyLimitFormSchema,
  minP: decimalTextSchema(PRESET_FIELDS.minP),
  name: PRESET_FIELDS.name,
  presencePenalty: decimalTextSchema(PRESET_FIELDS.presencePenalty),
  repeatPenalty: decimalTextSchema(PRESET_FIELDS.repeatPenalty),
  repeatPenaltyRange: decimalTextSchema(PRESET_FIELDS.repeatPenaltyRange),
  temperature: decimalTextSchema(PRESET_FIELDS.temperature),
  topK: decimalTextSchema(PRESET_FIELDS.topK),
  topP: decimalTextSchema(PRESET_FIELDS.topP),
});
