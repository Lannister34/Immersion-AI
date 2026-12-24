import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterAvatarNotFoundError, CharacterNotFoundError } from './character-errors.js';

export interface DeleteCharacterAvatarDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'delete'>;
  readonly characterCards: Pick<CharacterCardStore, 'findSummary'>;
}

export async function deleteCharacterAvatar(
  characterId: string,
  { characterAvatars, characterCards }: DeleteCharacterAvatarDependencies,
): Promise<void> {
  const summary = await characterCards.findSummary(characterId);
  if (!summary) {
    throw new CharacterNotFoundError(characterId);
  }

  const removed = await characterAvatars.delete(summary.id);
  if (!removed) {
    throw new CharacterAvatarNotFoundError(characterId);
  }
}
