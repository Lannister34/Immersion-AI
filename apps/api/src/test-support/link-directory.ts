import fs from 'node:fs/promises';

import { errnoCodeOf } from '../platform/errno.js';

const LINKS_UNAVAILABLE_CODES = new Set(['EACCES', 'EINVAL', 'ENOSYS', 'ENOTSUP', 'EPERM', 'UNKNOWN']);

export interface SkippableTest {
  skip(reason: string): never;
}

export async function linkDirectory(test: SkippableTest, target: string, link: string): Promise<void> {
  try {
    await fs.symlink(target, link, 'junction');
  } catch (error) {
    const code = errnoCodeOf(error);

    if (code === null || !LINKS_UNAVAILABLE_CODES.has(code)) {
      throw error;
    }

    test.skip(`this platform cannot create a directory link in the temporary folder: ${code}`);
  }
}
