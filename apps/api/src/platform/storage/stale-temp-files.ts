import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { isErrnoCode } from '../errno-code.js';
import type { LogPort } from '../logging/log-port.js';
import { isAtomicWriteTempName } from './atomic-write-temp-name.js';

export interface StaleTempFileSweep {
  readonly removed: number;
  readonly failed: number;
}

export interface StaleTempFileSweepOptions {
  readonly olderThan: Date;
  readonly logger: LogPort;
}

type TempFileOutcome = 'removed' | 'kept' | 'vanished' | 'failed';

async function reclaimTempFile(
  filePath: string,
  { olderThan, logger }: StaleTempFileSweepOptions,
): Promise<TempFileOutcome> {
  try {
    const stats = await fs.lstat(filePath);

    if (!stats.isFile() || stats.mtime.getTime() >= olderThan.getTime()) {
      return 'kept';
    }

    await fs.unlink(filePath);
    logger.info({ path: filePath, modifiedAt: stats.mtime.toISOString() }, 'Removed a stale temporary file');

    return 'removed';
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT')) {
      return 'vanished';
    }

    logger.warn({ err: error, path: filePath }, 'Failed to reclaim a temporary file');

    return 'failed';
  }
}

async function readDirectory(directory: string, logger: LogPort): Promise<Dirent[] | 'vanished' | 'failed'> {
  try {
    return await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT')) {
      return 'vanished';
    }

    logger.warn({ err: error, path: directory }, 'Failed to read a folder while looking for stale temporary files');

    return 'failed';
  }
}

export async function reclaimStaleTempFiles(
  root: string,
  options: StaleTempFileSweepOptions,
): Promise<StaleTempFileSweep> {
  const pending = [root];
  let removed = 0;
  let failed = 0;

  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    const entries = await readDirectory(directory, options.logger);

    if (entries === 'failed') {
      failed += 1;
      continue;
    }

    if (entries === 'vanished') {
      continue;
    }

    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        pending.push(entryPath);
      } else if (entry.isFile() && isAtomicWriteTempName(entry.name)) {
        const outcome = await reclaimTempFile(entryPath, options);
        removed += outcome === 'removed' ? 1 : 0;
        failed += outcome === 'failed' ? 1 : 0;
      }
    }
  }

  return { removed, failed };
}
