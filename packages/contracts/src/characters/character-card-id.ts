export function characterCardIdOf(characterId: string): string {
  return characterId.replace(/\.(?:json|png)$/iu, '.json');
}
