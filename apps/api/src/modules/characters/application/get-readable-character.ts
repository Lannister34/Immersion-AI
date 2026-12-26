import type { CharacterDetailDto } from '@immersion/contracts/characters';

import { CharacterNotFoundError } from './character-errors.js';
import { type FindCharacterDependencies, findCharacter } from './find-character.js';

export async function getReadableCharacter(
  id: string,
  dependencies: FindCharacterDependencies,
): Promise<CharacterDetailDto> {
  const character = await findCharacter(id, dependencies);
  if (!character) {
    throw new CharacterNotFoundError(id);
  }
  return character;
}
