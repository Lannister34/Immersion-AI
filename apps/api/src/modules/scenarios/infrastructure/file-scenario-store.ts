import type { Clock } from '../../../platform/clock/clock.js';
import type { KeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { createJsonFileCollection, type StoredDocumentRead } from '../../../platform/storage/json-file-collection.js';
import { InvalidScenarioFileError, ScenarioUnreadableError } from '../application/scenario-errors.js';
import type { ScenarioRecord, ScenarioStore } from '../application/scenario-store.js';
import { toScenarioFields, toScenarioRecord, toStoredScenario } from './stored-scenario.js';
import { type StoredScenario, StoredScenarioSchema } from './stored-scenario-schema.js';

export interface FileScenarioStoreOptions {
  readonly clock: Clock;
  readonly directory: string;
  readonly logger: LogPort;
  readonly writeQueue: KeyedSerialQueue<string>;
}

function recordFrom(id: string, result: StoredDocumentRead<StoredScenario>): ScenarioRecord | null {
  if (result.kind === 'damaged') throw new ScenarioUnreadableError(id);
  return result.kind === 'found' ? toScenarioRecord(result.document) : null;
}

export function createFileScenarioStore({
  clock,
  directory,
  logger,
  writeQueue,
}: FileScenarioStoreOptions): ScenarioStore {
  const scenarios = createJsonFileCollection({
    clock,
    directory,
    fallbackBaseName: 'scenario',
    logger,
    storedSchema: StoredScenarioSchema,
    writeQueue,
  });

  return {
    list: async () => (await scenarios.list()).map(toScenarioRecord),
    read: async (id) => recordFrom(id, await scenarios.read(id)),
    create: async (fields) => toScenarioRecord(await scenarios.create(fields.name, toStoredScenario(fields))),
    async importFile(file) {
      const result = await scenarios.importFile(file);
      if (result.kind === 'refused') throw new InvalidScenarioFileError(result.refusal);
      return toScenarioRecord(result.document);
    },
    update: async (id, change) =>
      recordFrom(id, await scenarios.update(id, (stored) => toStoredScenario(change(toScenarioFields(id, stored))))),
    delete: (id) => scenarios.delete(id),
  };
}
