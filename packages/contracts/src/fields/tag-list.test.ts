import { describe, expect, it } from 'vitest';

import { TAG_LIST_MAX_COUNT, TAG_MAX_LENGTH, TagListSchema } from './tag-list.js';

const LONGEST_TAG = 'ё'.repeat(60);

describe('TagListSchema', () => {
  it('keeps the value of its limits', () => {
    expect({ TAG_LIST_MAX_COUNT, TAG_MAX_LENGTH }).toEqual({ TAG_LIST_MAX_COUNT: 50, TAG_MAX_LENGTH: 60 });
  });

  it('accepts 50 tags of 60 characters', () => {
    const tags = Array.from({ length: 50 }, () => LONGEST_TAG);

    expect(TagListSchema.parse(tags)).toEqual(tags);
  });

  it('rejects a 61-character tag and a 51st tag', () => {
    expect(TagListSchema.safeParse([`${LONGEST_TAG}ё`]).success).toBe(false);
    expect(TagListSchema.safeParse(Array.from({ length: 51 }, () => 'тег')).success).toBe(false);
  });

  it('trims a tag before measuring it and rejects one made of spaces', () => {
    expect(TagListSchema.parse([`  ${LONGEST_TAG}\n`])).toEqual([LONGEST_TAG]);
    expect(TagListSchema.safeParse([' \t ']).success).toBe(false);
  });
});
