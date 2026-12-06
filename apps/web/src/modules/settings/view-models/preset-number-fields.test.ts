import { describe, expect, it } from 'vitest';

import { REPLY_LIMIT_NUMBER_FIELD, SAMPLER_NUMBER_FIELDS } from './preset-number-fields';

describe('SAMPLER_NUMBER_FIELDS', () => {
  it('reads the bounds from the preset contract and leaves the reply limit to its own field', () => {
    expect(SAMPLER_NUMBER_FIELDS.map((field) => field.key)).not.toContain('maxTokens');
    expect(SAMPLER_NUMBER_FIELDS.find((field) => field.key === 'topP')?.limits).toEqual({
      integer: false,
      maximum: 1,
      minimum: 0,
    });
    expect(SAMPLER_NUMBER_FIELDS.find((field) => field.key === 'presencePenalty')?.limits).toEqual({
      integer: false,
      maximum: 5,
      minimum: -5,
    });
    expect(REPLY_LIMIT_NUMBER_FIELD.limits).toEqual({ integer: true, maximum: 10_000_000, minimum: 1 });
  });
});
