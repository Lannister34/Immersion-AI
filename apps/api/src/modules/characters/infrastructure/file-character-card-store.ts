import { isPlainFileName } from '@immersion/contracts/file-names';

import type { Clock } from '../../../platform/clock/clock.js';
import type { KeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { createJsonFileCollection, type StoredDocumentRead } from '../../../platform/storage/json-file-collection.js';
import type { CharacterCardStore, CharacterRecord } from '../application/character-card-store.js';
import { CharacterUnreadableError } from '../application/character-errors.js';
import {
  avatarFileNamesOf,
  baseNameOf,
  CARD_FILE_EXTENSION,
  isAvatarFileName,
  isCardFileName,
  isPngFileName,
} from './character-file-names.js';
import { createLegacyPngCardMigration } from './legacy-png-card-migration.js';
import { toCharacterFields, toCharacterRecord, toStoredCharacter } from './stored-character.js';
import { type StoredCharacter, StoredCharacterSchema } from './stored-character-schema.js';

export interface FileCharacterCardStoreOptions {
  readonly clock: Clock;
  readonly directory: string;
  readonly logger: LogPort;
  readonly writeQueue: KeyedSerialQueue<string>;
}

function recordFrom(id: string, result: StoredDocumentRead<StoredCharacter>): CharacterRecord | null {
  if (result.kind === 'damaged') throw new CharacterUnreadableError(id);
  return result.kind === 'found' ? toCharacterRecord(result.document) : null;
}

export function createFileCharacterCardStore({
  clock,
  directory,
  logger,
  writeQueue,
}: FileCharacterCardStoreOptions): CharacterCardStore {
  const cards = createJsonFileCollection({
    clock,
    directory,
    fallbackBaseName: 'character',
    logger,
    reservedSiblings: avatarFileNamesOf,
    storedSchema: StoredCharacterSchema,
    writeQueue,
  });
  const migration = createLegacyPngCardMigration({ directory, logger });

  async function cardIdOfImage(imageId: string): Promise<string | null> {
    const base = baseNameOf(imageId);
    const cardId = `${base}${CARD_FILE_EXTENSION}`;
    if (!isPlainFileName(imageId) || !isPlainFileName(cardId)) return null;

    if (!(await cards.has(cardId))) {
      await migration.migrateOne(isPngFileName(imageId) ? imageId : `${base}.png`);
    }
    return cardId;
  }

  async function cardIdOf(id: string): Promise<string | null> {
    if (isCardFileName(id)) return id;
    return isAvatarFileName(id) ? cardIdOfImage(id) : null;
  }

  return {
    async list() {
      await migration.migrateAll();
      return (await cards.list()).map(toCharacterRecord);
    },

    async resolveId(id) {
      const cardId = await cardIdOf(id);
      return cardId !== null && (await cards.has(cardId)) ? cardId : null;
    },

    async read(id) {
      const cardId = await cardIdOf(id);
      return cardId === null ? null : recordFrom(cardId, await cards.read(cardId));
    },

    create: async (fields) => toCharacterRecord(await cards.create(fields.name, toStoredCharacter(fields))),

    async update(id, change) {
      const cardId = await cardIdOf(id);
      if (cardId === null) return null;

      const result = await cards.update(cardId, (stored) =>
        toStoredCharacter(change(toCharacterFields(cardId, stored))),
      );
      return recordFrom(cardId, result);
    },

    delete: (id) => cards.delete(id),
  };
}
