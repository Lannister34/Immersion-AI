function opaqueTagOf(entityTag: string): string {
  return entityTag.trim().replace(/^W\//u, '');
}

export function matchesIfNoneMatch(ifNoneMatch: string | undefined, entityTag: string): boolean {
  if (ifNoneMatch === undefined) return false;
  if (ifNoneMatch.trim() === '*') return true;
  return ifNoneMatch.split(',').some((candidate) => opaqueTagOf(candidate) === opaqueTagOf(entityTag));
}
