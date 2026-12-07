import { ChatSamplingOverridesDtoSchema } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { STORED_SAMPLING_KEYS } from './stored-sampling-keys.js';

describe('STORED_SAMPLING_KEYS', () => {
  it('maps every sampling override to its own snake_case stored key', () => {
    const storedKeys = Object.values(STORED_SAMPLING_KEYS);

    expect(Object.keys(STORED_SAMPLING_KEYS).sort()).toEqual(Object.keys(ChatSamplingOverridesDtoSchema.shape).sort());
    expect(new Set(storedKeys).size).toBe(storedKeys.length);
    expect(storedKeys.every((key) => /^[a-z]+(?:_[a-z]+)*$/u.test(key))).toBe(true);
  });
});
