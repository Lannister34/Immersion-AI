import { describe, expect, it } from 'vitest';

import { matchesIfNoneMatch } from './if-none-match.js';

const ENTITY_TAG = 'W/"1793527200123-13"';

describe('matchesIfNoneMatch', () => {
  it.each([
    'W/"1793527200123-13"',
    '"1793527200123-13"',
    '"other", W/"1793527200123-13"',
    'W/"other",W/"1793527200123-13"',
    ' * ',
  ])('matches %j', (header) => {
    expect(matchesIfNoneMatch(header, ENTITY_TAG)).toBe(true);
  });

  it.each([
    undefined,
    '',
    ',',
    'W/"1793527200123-14"',
    '1793527200123-13',
    'w/"1793527200123-13"',
    '"1793527200123-13',
    '"*"',
  ])('does not match %j', (header) => {
    expect(matchesIfNoneMatch(header, ENTITY_TAG)).toBe(false);
  });

  it('compares a strong tag weakly', () => {
    expect(matchesIfNoneMatch('W/"a"', '"a"')).toBe(true);
  });
});
