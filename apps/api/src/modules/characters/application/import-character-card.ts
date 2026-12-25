import type { CharacterDetailDto } from '@immersion/contracts/characters';

import type { Clock } from '../../../platform/clock/clock.js';
import {
  InvalidCharacterCardError,
  readPngCharacterCard,
  stripPngCharacterCardChunks,
} from '../domain/png-character-card.js';
import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import { getCharacter } from './get-character.js';

export interface ImportCharacterCardInput {
  contentBase64: string;
  fileName: string;
}

export interface ImportCharacterCardDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionOf' | 'write'>;
  readonly characterCards: Pick<CharacterCardStore, 'create' | 'read'>;
  readonly clock: Clock;
}

export async function importCharacterCard(
  input: ImportCharacterCardInput,
  { characterAvatars, characterCards, clock }: ImportCharacterCardDependencies,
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

  await characterAvatars.write(created.id, stripPngCharacterCardChunks(pngBuffer), '.png');

  return getCharacter(created.id, { characterAvatars, characterCards });
}
