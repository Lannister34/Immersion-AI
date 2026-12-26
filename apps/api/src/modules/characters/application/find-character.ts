import type { CharacterDetailDto } from '@immersion/contracts/characters';

import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { toCharacterDetailDto } from './character-dto.js';
import { CharacterUnreadableError } from './character-errors.js';

export interface FindCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'read'>;
}

export async function findCharacter(
  id: string,
  { characterAvatars, characterCards }: FindCharacterDependencies,
): Promise<CharacterDetailDto | null> {
  try {
    const record = await characterCards.read(id);
    return record ? toCharacterDetailDto(record, await characterAvatars.versionOf(record.id)) : null;
  } catch (error) {
    if (error instanceof CharacterUnreadableError) return null;
    throw error;
  }
}
