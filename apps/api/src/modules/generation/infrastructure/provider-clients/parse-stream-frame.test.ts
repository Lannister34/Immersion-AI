import { describe, expect, it } from 'vitest';

import { ProviderStreamMalformedError } from '../../application/generation-errors.js';
import { parseStreamFrame } from './parse-stream-frame.js';

describe('parseStreamFrame', () => {
  it('reads the JSON of a stream frame, text outside ASCII included', () => {
    expect(parseStreamFrame('{"delta":{"text":"Привет 🌍"}}')).toEqual({ delta: { text: 'Привет 🌍' } });
  });

  it('fails a frame that is not JSON as a malformed provider stream', () => {
    expect(() => parseStreamFrame('{"choices":[{"delta":')).toThrow(ProviderStreamMalformedError);
  });
});
