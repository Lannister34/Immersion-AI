import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface DeleteCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'delete'>;
  readonly characterCards: Pick<CharacterCardStore, 'delete'>;
}

export async function deleteCharacter(
  id: string,
  { characterAvatars, characterCards }: DeleteCharacterDependencies,
): Promise<void> {
  const removed = await characterCards.delete(id);
  if (!removed) {
    throw new CharacterNotFoundError(id);
  }
  await characterAvatars.delete(id);
}
