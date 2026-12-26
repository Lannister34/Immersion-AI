import type { CharacterDetailDto } from '@immersion/contracts/characters';

import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { toCharacterDetailDto } from './character-dto.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface GetCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'read'>;
}

export async function getCharacter(
  id: string,
  { characterAvatars, characterCards }: GetCharacterDependencies,
): Promise<CharacterDetailDto> {
  const record = await characterCards.read(id);
  if (!record) {
    throw new CharacterNotFoundError(id);
  }
  return toCharacterDetailDto(record, await characterAvatars.versionOf(record.id));
}
