import fs from 'node:fs';
import path from 'node:path';

import type { LogPort } from '../../../platform/logging/log-port.js';

const LOG_TAIL_BYTES = 256 * 1024;

export interface RuntimeLogFile {
  open(): void;
  write(line: string): void;
  close(): void;
  readTail(maxLines: number): string[];
}

export interface RuntimeLogFileOptions {
  readonly filePath: string;
  readonly logger: LogPort;
}

export function createRuntimeLogFile({ filePath, logger }: RuntimeLogFileOptions): RuntimeLogFile {
  let logStream: fs.WriteStream | null = null;

  function close() {
    logStream?.end();
    logStream = null;
  }

  return {
    open() {
      close();

      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        logStream = fs.createWriteStream(filePath, { flags: 'w' });
      } catch (error) {
        logger.warn({ err: error }, 'Failed to open llm-server log file');
        logStream = null;
      }
    },

    write(line) {
      try {
        logStream?.write(`${line}\n`);
      } catch (error) {
        logger.warn({ err: error }, 'Failed to write llm-server log line');
      }
    },

    close,

    readTail(maxLines) {
      try {
        const { size } = fs.statSync(filePath);
        const start = Math.max(0, size - LOG_TAIL_BYTES);
        const handle = fs.openSync(filePath, 'r');

        try {
          const buffer = Buffer.alloc(size - start);
          fs.readSync(handle, buffer, 0, buffer.length, start);

          return buffer
            .toString('utf8')
            .split(/\r?\n/u)
            .filter((line) => line.length > 0)
            .slice(-maxLines);
        } finally {
          fs.closeSync(handle);
        }
      } catch {
        return [];
      }
    },
  };
}
