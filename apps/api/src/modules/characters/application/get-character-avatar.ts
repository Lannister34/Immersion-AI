import { detectImageMimeType } from '../../../platform/images/image-signatures.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterAvatarNotFoundError, CharacterNotFoundError } from './character-errors.js';

export interface CharacterAvatarPayload {
  readonly bytes: Buffer;
  readonly contentType: string;
  readonly version: number;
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

  const avatar = await characterAvatars.read(summary.id);
  if (!avatar) {
    throw new CharacterAvatarNotFoundError(characterId);
  }
  return {
    bytes: avatar.bytes,
    contentType: detectImageMimeType(avatar.bytes) ?? 'application/octet-stream',
    version: avatar.version,
  };
}
