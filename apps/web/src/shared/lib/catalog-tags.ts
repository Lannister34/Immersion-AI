import { compareNames } from './catalog-order';

const TAG_CLOUD_LIMIT = 12;

interface Tagged {
  readonly tags: readonly string[];
}

export function buildTagCloud(items: readonly Tagged[]): readonly (readonly [string, number])[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const tag of item.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts)
    .sort(([leftTag, leftCount], [rightTag, rightCount]) => rightCount - leftCount || compareNames(leftTag, rightTag))
    .slice(0, TAG_CLOUD_LIMIT);
}

export function toggleTag(activeTags: readonly string[], tag: string): readonly string[] {
  return activeTags.includes(tag) ? activeTags.filter((value) => value !== tag) : [...activeTags, tag];
}

export function filterByTags<T extends Tagged>(items: readonly T[], activeTags: readonly string[]): readonly T[] {
  return items.filter((item) => activeTags.every((tag) => item.tags.includes(tag)));
}
