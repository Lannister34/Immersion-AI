import type { Clock } from '../../../platform/clock/clock.js';
import type { KeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { createJsonFileCollection, type StoredDocumentRead } from '../../../platform/storage/json-file-collection.js';
import { LorebookUnreadableError } from '../application/lorebook-errors.js';
import type { LorebookRecord, LorebookStore } from '../application/lorebook-store.js';
import { toLorebookRecord, toStoredLorebook } from './stored-lorebook.js';
import { type StoredLorebook, StoredLorebookSchema } from './stored-lorebook-schema.js';

export interface FileLorebookStoreOptions {
  readonly clock: Clock;
  readonly directory: string;
  readonly logger: LogPort;
  readonly writeQueue: KeyedSerialQueue<string>;
}

function recordFrom(id: string, result: StoredDocumentRead<StoredLorebook>): LorebookRecord | null {
  if (result.kind === 'damaged') throw new LorebookUnreadableError(id);
  return result.kind === 'found' ? toLorebookRecord(result.document) : null;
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

  return {
    list: async () => (await lorebooks.list()).map(toLorebookRecord),
    read: async (id) => recordFrom(id, await lorebooks.read(id)),
    create: async (fields) => toLorebookRecord(await lorebooks.create(fields.name, toStoredLorebook(fields))),
    replace: async (id, fields) => recordFrom(id, await lorebooks.update(id, () => toStoredLorebook(fields))),
    delete: (id) => lorebooks.delete(id),
  };
}
