import type { CharacterDetailDto } from '@immersion/contracts/characters';

import type { Clock } from '../../../platform/clock/clock.js';
import { assertWritableCharacterTemplates } from './assert-writable-character-templates.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore, CharacterFields } from './character-card-store.js';
import { toCharacterDetailDto } from './character-dto.js';
import { CharacterNotFoundError } from './character-errors.js';

export interface SaveCharacterDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'create' | 'read' | 'replace'>;
  readonly clock: Clock;
}

export async function updateCharacter(
  id: string,
  fields: CharacterFields,
  { characterAvatars, characterCards, clock }: SaveCharacterDependencies,
): Promise<CharacterDetailDto> {
  const existing = await characterCards.read(id);
  if (!existing) {
    throw new CharacterNotFoundError(id);
  }
  assertWritableCharacterTemplates(fields, existing);
  const saved = await characterCards.replace(existing.id, fields, clock.now().toISOString());
  return toCharacterDetailDto(saved, await characterAvatars.versionOf(saved.id));
}

export async function createCharacter(
  fields: CharacterFields,
  { characterAvatars, characterCards, clock }: SaveCharacterDependencies,
): Promise<CharacterDetailDto> {
  assertWritableCharacterTemplates(fields, null);
  const created = await characterCards.create(fields, clock.now().toISOString());
  return toCharacterDetailDto(created, await characterAvatars.versionOf(created.id));
}
