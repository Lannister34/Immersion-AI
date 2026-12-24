import { describe, expect, it } from 'vitest';

import { groupByKey } from './group-by-key.js';

describe('groupByKey', () => {
  it('keeps groups in order of their first item and items in their given order', () => {
    expect(groupByKey(['б1', 'а1', 'б2', 'а2'], (item) => item.charAt(0))).toEqual([
      ['б1', 'б2'],
      ['а1', 'а2'],
    ]);
  });

  it('groups by keys that are names of built-in object members', () => {
    expect(groupByKey(['__proto__', 'constructor', '__proto__'], (item) => item)).toEqual([
      ['__proto__', '__proto__'],
      ['constructor'],
    ]);
  });

  it('gives no groups for no items', () => {
    expect(groupByKey([], String)).toEqual([]);
  });
});
