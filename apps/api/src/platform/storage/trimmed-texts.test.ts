import { describe, expect, it } from 'vitest';

import { trimmedTexts } from './trimmed-texts.js';

describe('trimmedTexts', () => {
  it('keeps the non-blank texts in order, trimmed, and drops every other value', () => {
    expect(trimmedTexts([' порт ', '', '\t\n', null, 7, ['маяк'], { тег: 'море' }, 'маяк', 'порт'])).toEqual([
      'порт',
      'маяк',
      'порт',
    ]);
  });
});
