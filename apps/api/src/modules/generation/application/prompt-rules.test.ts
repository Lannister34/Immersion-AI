import { describe, expect, it } from 'vitest';

import { numberedRules } from './prompt-rules.js';

describe('numberedRules', () => {
  it('puts each rule on its own line, numbered from one in the given order', () => {
    expect(numberedRules(['Пиши кратко.', 'Keep {{user}} as is.', '3. already numbered'])).toBe(
      '1. Пиши кратко.\n2. Keep {{user}} as is.\n3. 3. already numbered',
    );
  });

  it('writes nothing for an empty list', () => {
    expect(numberedRules([])).toBe('');
  });
});
