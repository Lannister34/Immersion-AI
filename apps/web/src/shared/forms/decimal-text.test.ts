import { describe, expect, it } from 'vitest';

import { parseDecimalText } from './decimal-text';

describe('parseDecimalText', () => {
  it('reads a decimal with a dot or a comma, around spaces', () => {
    expect(parseDecimalText(' 0,72 ')).toBe(0.72);
    expect(parseDecimalText('-5')).toBe(-5);
    expect(parseDecimalText('.5')).toBe(0.5);
    expect(parseDecimalText('600')).toBe(600);
  });

  it('treats empty text as a missing value, never zero', () => {
    expect(parseDecimalText('')).toBeUndefined();
    expect(parseDecimalText('   ')).toBeUndefined();
  });

  it('reads back the exponent form String gives very small and very large numbers', () => {
    expect(parseDecimalText(String(1e-7))).toBe(1e-7);
    expect(parseDecimalText('2,5E3')).toBe(2500);
  });

  it('refuses notations Number accepts but nobody types as a decimal', () => {
    for (const text of ['0x10', '0b1', 'Infinity', '1.2.3', '1,000.5', 'e5', 'abc']) {
      expect(parseDecimalText(text)).toBeNaN();
    }
  });
});
