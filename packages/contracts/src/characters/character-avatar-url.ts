export function characterAvatarUrl(characterId: string, version?: number): string {
  const url = `/api/characters/${encodeURIComponent(characterId)}/avatar`;
  return version === undefined ? url : `${url}?v=${version}`;
}
