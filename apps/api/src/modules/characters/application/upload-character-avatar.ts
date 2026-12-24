import type { CharacterDetailDto, UploadCharacterAvatarCommand } from '@immersion/contracts/characters';
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import { detectAvatarImageFormat } from './avatar-image-format.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { CharacterNotFoundError, InvalidAvatarImageError } from './character-errors.js';
import { findCharacter } from './find-character.js';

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

  const bytes = Buffer.from(command.contentBase64, 'base64');
  if (bytes.length === 0) {
    throw new InvalidAvatarImageError('Файл аватара пуст.');
  }
  if (bytes.length > IMAGE_UPLOAD_MAX_BYTES) {
    throw new InvalidAvatarImageError(`Файл аватара больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`);
  }

  const format = detectAvatarImageFormat(bytes);
  if (!format || format.mimeType !== command.mimeType) {
    throw new InvalidAvatarImageError('Содержимое файла не совпадает с заявленным форматом изображения.');
  }

  await characterAvatars.write(summary.id, bytes, format.extension);

  const detail = await findCharacter(summary.id, { characterAvatars, characterCards });
  if (!detail) {
    throw new CharacterNotFoundError(characterId);
  }
  return detail;
}
