import type { CharacterDetailDto, SaveCharacterCommand } from '@immersion/contracts/characters';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { readImageUpload } from '../../../shared/lib/read-image-upload';
import type { HeldAvatar } from '../view-models/held-avatar';
import { uploadCharacterAvatar } from './character-avatar';
import { createCharacter } from './save-character';

export interface SavedCharacterOutcome {
  character: CharacterDetailDto;
  failedAvatar: HeldAvatar | null;
}

export async function createCharacterWithAvatar(
  command: SaveCharacterCommand,
  avatar: File | null,
): Promise<SavedCharacterOutcome> {
  const { character } = await createCharacter(command);
  if (avatar === null) return { character, failedAvatar: null };

  try {
    const uploaded = await uploadCharacterAvatar(character.id, await readImageUpload(avatar));
    return { character: uploaded.character, failedAvatar: null };
  } catch (error) {
    const failure = getApiErrorMessage(error, 'Не удалось загрузить аватар.');
    return { character, failedAvatar: { failure, file: avatar } };
  }
}
