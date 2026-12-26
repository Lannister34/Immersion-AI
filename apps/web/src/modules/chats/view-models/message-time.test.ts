import { describe, expect, it } from 'vitest';

import { formatMessageTime } from './message-time';

describe('formatMessageTime', () => {
  it('formats a timestamp as hours and minutes of the local day', () => {
    expect(formatMessageTime('2026-12-02T08:05:00.000Z')).toBe('09:05');
    expect(formatMessageTime('2026-12-02T23:30:00.000Z')).toBe('00:30');
  });

  it('gives an empty label for a timestamp that cannot be read', () => {
    expect(formatMessageTime('вчера вечером')).toBe('');
    expect(formatMessageTime('')).toBe('');
  });
});
