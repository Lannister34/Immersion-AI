import { avatarContentTypeOf } from './avatar-image-format.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterAvatarNotFoundError, CharacterNotFoundError } from './character-errors.js';

export interface CharacterAvatarPayload {
  body: Buffer;
  contentType: string;
}

export interface GetCharacterAvatarDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'read'>;
  readonly characterCards: Pick<CharacterCardStore, 'findSummary'>;
}

export async function getCharacterAvatar(
  characterId: string,
  { characterAvatars, characterCards }: GetCharacterAvatarDependencies,
): Promise<CharacterAvatarPayload> {
  const summary = await characterCards.findSummary(characterId);
  if (!summary) {
    throw new CharacterNotFoundError(characterId);
  }

  const body = await characterAvatars.read(summary.id);
  if (!body) {
    throw new CharacterAvatarNotFoundError(characterId);
  }
  return {
    body,
    contentType: avatarContentTypeOf(body),
  };
}
