import { describe, expect, it } from 'vitest';

import { truncateToCodePoints } from './code-point-truncation.js';

describe('truncateToCodePoints', () => {
  it.each([
    ['a shorter text', 'Маяк', 5, 'Маяк'],
    ['a text at the limit', 'Маяк', 4, 'Маяк'],
    ['a longer text', 'Маяк на скале', 4, 'Маяк'],
    ['an emoji at the limit', 'абв🌊где', 4, 'абв🌊'],
    ['nothing', '', 4, ''],
  ])('cuts %s without splitting a character', (_name, text, limit, expected) => {
    expect(truncateToCodePoints(text, limit)).toBe(expected);
  });
});
