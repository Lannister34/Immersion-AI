import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface DeleteCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'delete'>;
  readonly characterCards: Pick<CharacterCardStore, 'delete' | 'findSummary'>;
}

export async function deleteCharacter(
  id: string,
  { characterAvatars, characterCards }: DeleteCharacterDependencies,
): Promise<void> {
  const summary = await characterCards.findSummary(id);
  if (!summary) {
    throw new CharacterNotFoundError(id);
  }

  await characterAvatars.delete(summary.id);
  const removed = await characterCards.delete(summary.id);
  if (!removed) {
    throw new CharacterNotFoundError(id);
  }
}
