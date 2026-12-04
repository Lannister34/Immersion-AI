import { describe, expect, it } from 'vitest';

import { llamaServerUrl } from './llama-server-address.js';

describe('llama-server address', () => {
  it('addresses llama-server on loopback, without a trailing slash', () => {
    expect(llamaServerUrl(59_999)).toBe('http://127.0.0.1:59999');
  });
});
