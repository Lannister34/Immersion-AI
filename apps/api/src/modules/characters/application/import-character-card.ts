import type { CharacterDetailDto } from '@immersion/contracts/characters';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import {
  InvalidCharacterCardError,
  readPngCharacterCard,
  stripPngCharacterCardChunks,
} from '../domain/png-character-card.js';
import { assertWritableCharacterTemplates } from './assert-writable-character-templates.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { getCharacter } from './get-character.js';

export interface ImportCharacterCardInput {
  contentBase64: string;
  fileName: string;
}

export interface ImportCharacterCardDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf' | 'write'>;
  readonly characterCards: Pick<CharacterCardStore, 'create' | 'delete' | 'read'>;
  readonly clock: Clock;
  readonly logger: LogPort;
}

async function removeCardWithoutAvatar(
  characterId: string,
  { characterCards, logger }: Pick<ImportCharacterCardDependencies, 'characterCards' | 'logger'>,
): Promise<void> {
  try {
    await characterCards.delete(characterId);
  } catch (error) {
    logger.error(
      { characterId, err: error },
      'Character import: failed to remove the card after its avatar could not be written; the card stays without an avatar',
    );
  }
}

export async function importCharacterCard(
  input: ImportCharacterCardInput,
  { characterAvatars, characterCards, clock, logger }: ImportCharacterCardDependencies,
): Promise<CharacterDetailDto> {
  const lower = input.fileName.toLowerCase();
  if (!lower.endsWith('.png')) {
    throw new InvalidCharacterCardError('Импортировать можно только карточки персонажей в формате PNG.');
  }

  const pngBuffer = Buffer.from(input.contentBase64, 'base64');
  if (pngBuffer.length === 0) {
    throw new InvalidCharacterCardError('Загруженный файл пуст.');
  }

  const card = readPngCharacterCard(pngBuffer);
  assertWritableCharacterTemplates(card, null);
  const avatarBytes = stripPngCharacterCardChunks(pngBuffer);

  const created = await characterCards.create(
    {
      description: card.description,
      exampleDialogue: card.exampleDialogue,
      firstMessage: card.firstMessage,
      name: card.name,
      personality: card.personality,
      scenario: card.scenario,
      systemPrompt: card.systemPrompt,
      tags: card.tags,
    },
    clock.now().toISOString(),
  );

  try {
    await characterAvatars.write(created.id, avatarBytes, '.png');
  } catch (error) {
    await removeCardWithoutAvatar(created.id, { characterCards, logger });
    throw error;
  }

  return getCharacter(created.id, { characterAvatars, characterCards });
}
