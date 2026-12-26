import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface DeleteCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'delete'>;
  readonly characterCards: Pick<CharacterCardStore, 'delete' | 'resolveId'>;
}

export async function deleteCharacter(
  id: string,
  { characterAvatars, characterCards }: DeleteCharacterDependencies,
): Promise<void> {
  const cardId = await characterCards.resolveId(id);
  if (cardId === null) {
    throw new CharacterNotFoundError(id);
  }

  await characterAvatars.delete(cardId);
  const removed = await characterCards.delete(cardId);
  if (!removed) {
    throw new CharacterNotFoundError(id);
  }
}
