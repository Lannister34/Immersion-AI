import fs from 'node:fs';

import type { LogPort } from '../../../platform/logging/log-port.js';

export interface RuntimeProcessRecord {
  pid: number;
  port: number;
  model: string;
  modelPath: string;
  mmprojPath?: string | null;
  launchConfig?: unknown;
}

export interface RuntimeProcessRecordFile {
  read(): RuntimeProcessRecord | null;
  write(record: RuntimeProcessRecord): void;
  remove(): void;
}

export interface RuntimeProcessRecordFileOptions {
  readonly filePath: string;
  readonly logger: LogPort;
}

export function createRuntimeProcessRecordFile({
  filePath,
  logger,
}: RuntimeProcessRecordFileOptions): RuntimeProcessRecordFile {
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
