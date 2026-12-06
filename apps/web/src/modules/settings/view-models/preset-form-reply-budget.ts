import { ReplyTokenLimitSchema, UNLIMITED_REPLY_TOKENS } from '@immersion/contracts/common';

import { parseDecimalText } from '../../../shared/forms/decimal-text';
import type { SamplerPresetFormValues } from '../forms/sampler-preset-form';
import { describeReplyBudget, type ReplyBudgetHint } from './reply-budget-hint';

function contextLengthOf(text: string): number {
  const value = parseDecimalText(text);
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : 0;
}

export function describeFormReplyBudget(
  values: Pick<SamplerPresetFormValues, 'maxContextLength' | 'maxTokens'>,
): ReplyBudgetHint | null {
  const contextLength = contextLengthOf(values.maxContextLength);

  if (values.maxTokens.unlimited) {
    return describeReplyBudget(contextLength, UNLIMITED_REPLY_TOKENS);
  }

  const limit = ReplyTokenLimitSchema.options[0].safeParse(parseDecimalText(values.maxTokens.limit));
  return limit.success ? describeReplyBudget(contextLength, limit.data) : null;
}
