import type { Clock } from '../../../platform/clock/clock.js';
import type { KeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import {
  createJsonFileCollection,
  type StoredDocument,
  type StoredDocumentRead,
} from '../../../platform/storage/json-file-collection.js';
import { InvalidLorebookFileError, LorebookUnreadableError } from '../application/lorebook-errors.js';
import type { LorebookRecord, LorebookStore } from '../application/lorebook-store.js';
import { toLorebookRecord, toStoredLorebook } from './stored-lorebook.js';
import { type StoredLorebook, StoredLorebookSchema } from './stored-lorebook-schema.js';
import { createUnreadableEntryLog } from './unreadable-entry-log.js';
import { unreadableEntryPlaces } from './world-info-entries.js';

export interface FileLorebookStoreOptions {
  readonly clock: Clock;
  readonly directory: string;
  readonly logger: LogPort;
  readonly writeQueue: KeyedSerialQueue<string>;
}

export function createFileLorebookStore({
  clock,
  directory,
  logger,
  writeQueue,
}: FileLorebookStoreOptions): LorebookStore {
  const lorebooks = createJsonFileCollection({
    clock,
    directory,
    fallbackBaseName: 'lorebook',
    logger,
    storedSchema: StoredLorebookSchema,
    writeQueue,
  });

  const unreadableEntries = createUnreadableEntryLog({ directory, logger });

  function recordFrom(document: StoredDocument<StoredLorebook>): LorebookRecord {
    unreadableEntries.report(document.id, unreadableEntryPlaces(document.stored.entries));
    return toLorebookRecord(document);
  }

  function recordFromRead(id: string, result: StoredDocumentRead<StoredLorebook>): LorebookRecord | null {
    if (result.kind === 'damaged') throw new LorebookUnreadableError(id);
    return result.kind === 'found' ? recordFrom(result.document) : null;
  }

  return {
    async list() {
      const documents = await lorebooks.list();
      unreadableEntries.forgetAllExcept(documents.map(({ id }) => id));
      return documents.map(recordFrom);
    },
    read: async (id) => recordFromRead(id, await lorebooks.read(id)),
    create: async (fields) => recordFrom(await lorebooks.create(fields.name, toStoredLorebook(fields))),
    async importFile(file) {
      const result = await lorebooks.importFile(file);
      if (result.kind === 'refused') throw new InvalidLorebookFileError(result.refusal);
      return recordFrom(result.document);
    },
    update: async (id, fields) =>
      recordFromRead(id, await lorebooks.update(id, (stored) => toStoredLorebook(fields, stored))),
    async delete(id) {
      const removed = await lorebooks.delete(id);
      if (removed) unreadableEntries.forget(id);
      return removed;
    },
  };
}
