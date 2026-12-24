import type { CharacterDetailDto } from '@immersion/contracts/characters';

import { CharacterNotFoundError } from './character-errors.js';
import { type FindCharacterDependencies, findCharacter } from './find-character.js';

export async function getCharacter(id: string, dependencies: FindCharacterDependencies): Promise<CharacterDetailDto> {
  const detail = await findCharacter(id, dependencies);
  if (!detail) {
    throw new CharacterNotFoundError(id);
  }
  return detail;
}
