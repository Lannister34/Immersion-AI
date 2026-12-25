import { describe, expect, it } from 'vitest';

import { isNearBottom } from './scroll-position';

describe('isNearBottom', () => {
  it('counts a position within the threshold as the bottom', () => {
    expect(isNearBottom({ clientHeight: 300, scrollHeight: 1000, scrollTop: 700 }, 80)).toBe(true);
    expect(isNearBottom({ clientHeight: 300, scrollHeight: 1000, scrollTop: 620 }, 80)).toBe(true);
  });

  it('does not count a position scrolled up past the threshold', () => {
    expect(isNearBottom({ clientHeight: 300, scrollHeight: 1000, scrollTop: 619 }, 80)).toBe(false);
  });

  it('counts content shorter than its container and a scroll bounced past the end as the bottom', () => {
    expect(isNearBottom({ clientHeight: 300, scrollHeight: 300, scrollTop: 0 }, 0)).toBe(true);
    expect(isNearBottom({ clientHeight: 300, scrollHeight: 1000, scrollTop: 730 }, 0)).toBe(true);
  });
});
