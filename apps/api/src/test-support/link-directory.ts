import fs from 'node:fs/promises';

import type { TestContext } from 'vitest';

const LINKS_UNAVAILABLE_CODES = new Set(['EACCES', 'EINVAL', 'ENOSYS', 'ENOTSUP', 'EPERM', 'UNKNOWN']);

export async function linkDirectory(context: Pick<TestContext, 'skip'>, target: string, link: string): Promise<void> {
  try {
    await fs.symlink(target, link, 'junction');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';

    if (!LINKS_UNAVAILABLE_CODES.has(code)) {
      throw error;
    }

    context.skip(`this platform cannot create a directory link in the temporary folder: ${code}`);
  }
}
