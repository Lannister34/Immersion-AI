import { describe, expect, it } from 'vitest';

import { describeFormReplyBudget } from './preset-form-reply-budget';

describe('describeFormReplyBudget', () => {
  it('shows what the limit leaves for the history', () => {
    const hint = describeFormReplyBudget({ maxContextLength: '32256', maxTokens: { limit: '2048', unlimited: false } });

    expect(hint?.text.replace(/ /gu, ' ')).toBe('На историю остаётся 30 208 из 32 256 токенов');
  });

  it('has no hint for a limit that is not a valid number', () => {
    expect(describeFormReplyBudget({ maxContextLength: '8192', maxTokens: { limit: '1,5', unlimited: false } })).toBe(
      null,
    );
  });
});
