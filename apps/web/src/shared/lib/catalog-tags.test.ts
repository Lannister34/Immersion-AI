import { describe, expect, it } from 'vitest';

import { buildTagCloud, filterByTags, toggleTag } from './catalog-tags';

describe('buildTagCloud', () => {
  it('counts the items of each tag, the most used first, and orders ties by name', () => {
    const items = [{ tags: ['том 10', 'море'] }, { tags: ['том 2', 'море'] }, { tags: ['ёлка'] }, { tags: [] }];

    expect(buildTagCloud(items)).toEqual([
      ['море', 2],
      ['ёлка', 1],
      ['том 2', 1],
      ['том 10', 1],
    ]);
  });

  it('keeps the twelve most used tags', () => {
    const rare = Array.from({ length: 12 }, (_, index) => `тег ${index + 1}`);
    const cloud = buildTagCloud([{ tags: [...rare, 'частый'] }, { tags: ['частый'] }]);

    expect(cloud.map(([tag]) => tag)).toEqual(['частый', ...rare.slice(0, 11)]);
  });

  it('counts tags named like the members of an object', () => {
    expect(buildTagCloud([{ tags: ['constructor', '__proto__'] }, { tags: ['constructor'] }])).toEqual([
      ['constructor', 2],
      ['__proto__', 1],
    ]);
  });
});

describe('toggleTag', () => {
  it('adds an inactive tag after the active ones', () => {
    expect(toggleTag(['море'], 'нуар')).toEqual(['море', 'нуар']);
  });

  it('removes an active tag', () => {
    expect(toggleTag(['море', 'нуар'], 'море')).toEqual(['нуар']);
  });
});

describe('filterByTags', () => {
  const both = { tags: ['море', 'нуар'] };
  const one = { tags: ['море'] };

  it('keeps the items that carry every active tag', () => {
    expect(filterByTags([both, one], ['нуар', 'море'])).toEqual([both]);
  });

  it('keeps every item while no tag is active', () => {
    expect(filterByTags([both, one], [])).toEqual([both, one]);
  });
});
