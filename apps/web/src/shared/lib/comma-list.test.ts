import { describe, expect, it } from 'vitest';

import { formatCommaList, parseCommaList } from './comma-list';

describe('comma list', () => {
  it('drops empty items and trims', () => {
    expect(parseCommaList(' нуар ,, ночь\n, \t ,гавань,')).toEqual(['нуар', 'ночь', 'гавань']);
    expect(parseCommaList(' , ')).toEqual([]);
  });

  it('formats with a comma and a space', () => {
    expect(formatCommaList(['нуар', 'ночь'])).toBe('нуар, ночь');
    expect(formatCommaList([])).toBe('');
  });
});
