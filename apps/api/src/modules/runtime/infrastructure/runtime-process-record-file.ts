import fs from 'node:fs';
import { rm } from 'node:fs/promises';

import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { decodeJsonFile } from '../../../platform/storage/json-file-decoding.js';
import type { RuntimeProcessRecordStore } from '../application/llama-server-ports.js';
import { StoredRuntimeProcessSchema } from './stored-runtime-process-schema.js';

export interface RuntimeProcessRecordFileOptions {
  readonly filePath: string;
  readonly logger: LogPort;
  readonly queue: SerialQueue;
}

function readBytesIfPresent(filePath: string): Buffer | null {
  try {
    return fs.readFileSync(filePath);
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) {
      return null;
    }

    throw error;
  }
}

export function createRuntimeProcessRecordFile({
  filePath,
  logger,
  queue,
}: RuntimeProcessRecordFileOptions): RuntimeProcessRecordStore {
  let isRemoved = false;

  return {
    read() {
      const bytes = isRemoved ? null : readBytesIfPresent(filePath);

      if (bytes === null) {
        return null;
      }

      const decoding = decodeJsonFile(bytes, StoredRuntimeProcessSchema);

      if (decoding.kind === 'damaged') {
        logger.warn(
          { damage: decoding.damage, path: filePath },
          'llm-process: the PID file is malformed; the llama-server it may name is not adopted',
        );
        return null;
      }

      return decoding.stored;
    },

    write(record) {
      isRemoved = false;

      return queue.run(() => writeJsonFileAtomically(filePath, record));
    },

    async remove() {
      isRemoved = true;

      try {
        await queue.run(() => rm(filePath, { force: true }));
      } catch (error) {
        logger.warn({ err: error, path: filePath }, 'llm-process: failed to remove the PID file');
      }
    },
  };
}
