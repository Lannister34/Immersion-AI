import type { CharacterDetailDto, UploadCharacterAvatarCommand } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import { decodeImageUpload, type ImageUploadRefusalMessages } from '../../../platform/images/decode-image-upload.js';
import { NEW_IMAGE_FILE_EXTENSION } from '../../../platform/images/image-file-extensions.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterNotFoundError, InvalidAvatarImageError } from './character-errors.js';
import { findCharacter } from './find-character.js';

const AVATAR_REFUSAL_MESSAGES: ImageUploadRefusalMessages = {
  empty: 'Файл аватара пуст.',
  tooLarge: `Файл аватара больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`,
};

export interface UploadCharacterAvatarDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf' | 'write'>;
  readonly characterCards: Pick<CharacterCardStore, 'findSummary' | 'read'>;
}

export async function uploadCharacterAvatar(
  characterId: string,
  command: UploadCharacterAvatarCommand,
  { characterAvatars, characterCards }: UploadCharacterAvatarDependencies,
): Promise<CharacterDetailDto> {
  const summary = await characterCards.findSummary(characterId);
  if (!summary) {
    throw new CharacterNotFoundError(characterId);
  }

  const image = decodeImageUpload(command, AVATAR_REFUSAL_MESSAGES);
  if (!image.accepted) {
    throw new InvalidAvatarImageError(image.message);
  }

  await characterAvatars.write(summary.id, image.bytes, NEW_IMAGE_FILE_EXTENSION[image.mimeType]);

  const detail = await findCharacter(summary.id, { characterAvatars, characterCards });
  if (!detail) {
    throw new CharacterNotFoundError(characterId);
  }
  return detail;
}
