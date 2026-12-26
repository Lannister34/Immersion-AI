import type { CharacterDetailDto } from '@immersion/contracts/characters';

import { assertWritableCharacterTemplates } from './assert-writable-character-templates.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore, CharacterFields } from './character-card-store.js';
import { toCharacterDetailDto } from './character-dto.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface UpdateCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'update'>;
}

export interface CreateCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'create'>;
}

export async function updateCharacter(
  id: string,
  fields: CharacterFields,
  { characterAvatars, characterCards }: UpdateCharacterDependencies,
): Promise<CharacterDetailDto> {
  const record = await characterCards.update(id, (stored) => {
    assertWritableCharacterTemplates(fields, stored);
    return fields;
  });
  if (!record) {
    throw new CharacterNotFoundError(id);
  }
  return toCharacterDetailDto({ ...record, ...fields }, await characterAvatars.versionOf(record.id));
}

export async function createCharacter(
  fields: CharacterFields,
  { characterAvatars, characterCards }: CreateCharacterDependencies,
): Promise<CharacterDetailDto> {
  assertWritableCharacterTemplates(fields, null);
  const record = await characterCards.create(fields);
  return toCharacterDetailDto({ ...record, ...fields }, await characterAvatars.versionOf(record.id));
}
