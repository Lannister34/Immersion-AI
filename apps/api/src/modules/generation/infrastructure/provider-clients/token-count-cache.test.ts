import { describe, expect, it } from 'vitest';

import { TokenCountCache } from './token-count-cache.js';

describe('TokenCountCache', () => {
  it('forgets the count read least recently once it is full', () => {
    const cache = new TokenCountCache(2);
    cache.set('первый', 1);
    cache.set('второй', 2);

    expect(cache.get('первый')).toBe(1);
    cache.set('третий', 3);

    expect(cache.get('второй')).toBeUndefined();
    expect(cache.get('первый')).toBe(1);
    expect(cache.get('третий')).toBe(3);
  });

  it('forgets nothing when a full cache is told a count it already holds', () => {
    const cache = new TokenCountCache(2);
    cache.set('первый', 1);
    cache.set('второй', 2);
    cache.set('второй', 2);

    expect(cache.get('первый')).toBe(1);
  });

  it('holds a count of 0', () => {
    const cache = new TokenCountCache(1);
    cache.set('', 0);

    expect(cache.get('')).toBe(0);
  });
});
