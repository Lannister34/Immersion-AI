const nameCollator = new Intl.Collator('ru-RU', { numeric: true });

export function compareNames(left: string, right: string): number {
  return nameCollator.compare(left, right);
}

interface Updated {
  readonly updatedAt: string;
}

export function compareLatestFirst(left: Updated, right: Updated): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}
