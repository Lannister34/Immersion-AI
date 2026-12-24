import fs from 'node:fs/promises';

import { hasErrnoCode } from '../../../platform/errno.js';

export async function realDirectoryPath(directory: string): Promise<string | null> {
  try {
    return await fs.realpath(directory);
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT') || hasErrnoCode(error, 'ENOTDIR')) {
      return null;
    }

    throw error;
  }
}
