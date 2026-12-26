import { describe, expect, it } from 'vitest';

import { recordHttpRequest } from './recorded-http-request.js';
import { recordedRequestAt } from './recorded-request-at.js';

describe('recordedRequestAt', () => {
  it('counts a position from the start, and a negative one from the end', async () => {
    const first = await recordHttpRequest('http://127.0.0.1:6006/первый', undefined);
    const last = await recordHttpRequest('http://127.0.0.1:6006/последний', undefined);

    expect(recordedRequestAt([first, last], 0)).toBe(first);
    expect(recordedRequestAt([first, last], -1)).toBe(last);
  });

  it('fails, naming how many requests there are, when none is at the position', async () => {
    const only = await recordHttpRequest('http://127.0.0.1:6006/первый', undefined);

    expect(() => recordedRequestAt([only], 1)).toThrow('No request was recorded at position 1; there are 1.');
    expect(() => recordedRequestAt([], -1)).toThrow('No request was recorded at position -1; there are 0.');
  });
});
