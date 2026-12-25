import fs from 'node:fs/promises';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { RuntimeLogTail } from '../application/llama-server-ports.js';
import { RuntimeLogUnreadableError } from '../application/runtime-errors.js';
import { decodeLogTail } from './decode-log-tail.js';

const LOG_TAIL_BYTES = 256 * 1024;

export interface RuntimeLogTailOptions {
  readonly filePath: string;
}

async function readUpToTail(file: fs.FileHandle, position: number): Promise<Uint8Array> {
  const buffer = Buffer.alloc(LOG_TAIL_BYTES);
  let length = 0;

  while (length < buffer.length) {
    const { bytesRead } = await file.read(buffer, length, buffer.length - length, position + length);

    if (bytesRead === 0) {
      break;
    }

    length += bytesRead;
  }

  return buffer.subarray(0, length);
}

export function createRuntimeLogTail({ filePath }: RuntimeLogTailOptions): RuntimeLogTail {
  async function readLines(maxLines: number): Promise<string[]> {
    const file = await fs.open(filePath, 'r');

    try {
      const { size } = await file.stat();
      const start = Math.max(0, size - LOG_TAIL_BYTES);

      return decodeLogTail(await readUpToTail(file, start), { maxLines, startsMidFile: start > 0 });
    } finally {
      await file.close();
    }
  }

  return {
    async readTail(maxLines) {
      try {
        return await readLines(maxLines);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) {
          return [];
        }

        throw new RuntimeLogUnreadableError(filePath, { cause: error });
      }
    },
  };
}
