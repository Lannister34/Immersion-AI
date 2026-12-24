import { describe, expect, it } from 'vitest';

import { formatBytes } from './format-bytes';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1024 ** 2, '1.0 MB'],
    [1024 ** 3, '1.0 GB'],
    [4_368_438_976, '4.1 GB'],
    [2 * 1024 ** 4, '2048.0 GB'],
  ])('shows %i bytes as %s', (bytes, label) => {
    expect(formatBytes(bytes)).toBe(label);
  });
});
