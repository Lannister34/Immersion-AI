import fs from 'node:fs';

import type { LogPort } from '../../../platform/logging/log-port.js';
import type { RuntimeProcessRecord, RuntimeProcessRecordStore } from '../application/llama-server-ports.js';

export interface RuntimeProcessRecordFileOptions {
  readonly filePath: string;
  readonly logger: LogPort;
}

export function createRuntimeProcessRecordFile({
  filePath,
  logger,
}: RuntimeProcessRecordFileOptions): RuntimeProcessRecordStore {
  return {
    read() {
      try {
        if (!fs.existsSync(filePath)) {
          return null;
        }

        // TODO: decode the record with a schema and treat only ENOENT as absent (RT-08)
        return JSON.parse(fs.readFileSync(filePath, 'utf8')) as RuntimeProcessRecord;
      } catch {
        return null;
      }
    },

    write(record) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(record), 'utf8');
      } catch (error) {
        logger.error({ err: error }, 'llm-process: failed to save PID file');
      }
    },

    remove() {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // TODO: log a PID file that cannot be removed instead of ignoring the error
      }
    },
  };
}
