import { describe, expect, it } from 'vitest';

import { trimTranscript } from './trim-transcript.js';

describe('trimTranscript with trim_middle', () => {
  it('keeps filling from the tail after a greeting larger than the budget', () => {
    expect(trimTranscript([500, 10, 10, 10, 10], 35, { pinnedTailCount: 1, strategy: 'trim_middle' })).toEqual([
      2, 3, 4,
    ]);
  });

  it('keeps filling from the head after an oversized late message', () => {
    expect(trimTranscript([10, 10, 10, 500, 10], 35, { pinnedTailCount: 1, strategy: 'trim_middle' })).toEqual([
      0, 1, 4,
    ]);
  });

  it('closes a side for good, so what it drops is one run even when messages past an oversized one would fit', () => {
    expect(trimTranscript([10, 500, 1, 1, 500, 10, 10], 100, { pinnedTailCount: 1, strategy: 'trim_middle' })).toEqual([
      0, 5, 6,
    ]);
  });

  it('takes the opening first when only one more message fits', () => {
    expect(trimTranscript([10, 10, 10, 10], 20, { pinnedTailCount: 1, strategy: 'trim_middle' })).toEqual([0, 3]);
  });

  it('alternates between the opening and the latest messages while both fit', () => {
    expect(trimTranscript([10, 10, 10, 10, 10, 10], 40, { pinnedTailCount: 1, strategy: 'trim_middle' })).toEqual([
      0, 1, 4, 5,
    ]);
  });
});

describe('trimTranscript with trim_start', () => {
  it('stops at the first message that does not fit', () => {
    expect(trimTranscript([1, 500, 10, 10], 100, { pinnedTailCount: 1, strategy: 'trim_start' })).toEqual([2, 3]);
  });
});

describe.each(['trim_start', 'trim_middle'] as const)('trimTranscript with %s', (strategy) => {
  it('keeps the pinned tail even over budget, and then nothing else, not even a free message', () => {
    expect(trimTranscript([0, 0, 50, 60], 100, { pinnedTailCount: 2, strategy })).toEqual([2, 3]);
  });

  it('charges the pinned tail before the rest of the history', () => {
    expect(trimTranscript([10, 90], 99, { pinnedTailCount: 1, strategy })).toEqual([1]);
    expect(trimTranscript([10, 90], 100, { pinnedTailCount: 1, strategy })).toEqual([0, 1]);
  });

  it('keeps everything when the history fits exactly', () => {
    expect(trimTranscript([10, 20, 30], 60, { pinnedTailCount: 1, strategy })).toEqual([0, 1, 2]);
  });

  it('keeps every message of a transcript shorter than the pinned tail', () => {
    expect(trimTranscript([50], 1, { pinnedTailCount: 2, strategy })).toEqual([0]);
    expect(trimTranscript([], 1, { pinnedTailCount: 2, strategy })).toEqual([]);
  });
});
