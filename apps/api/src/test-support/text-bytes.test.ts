import { describe, expect, it } from 'vitest';

import { MISHA_IN_CP1251, textBytes, UTF8_BYTE_ORDER_MARK } from './text-bytes.js';

describe('textBytes', () => {
  it('encodes text as UTF-8 and joins it with raw bytes in order', () => {
    expect([...textBytes(UTF8_BYTE_ORDER_MARK, 'Ё', MISHA_IN_CP1251)]).toEqual([
      0xef, 0xbb, 0xbf, 0xd0, 0x81, 0xcc, 0xe8, 0xf8, 0xe0,
    ]);
  });
});
