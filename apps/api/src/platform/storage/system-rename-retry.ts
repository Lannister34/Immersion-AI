import fs from 'node:fs/promises';

import type { RenameRetryDependencies } from './rename-with-retry.js';

function waitMilliseconds(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export const SYSTEM_RENAME_RETRY: RenameRetryDependencies = {
  platform: process.platform,
  rename: (from, to) => fs.rename(from, to),
  wait: waitMilliseconds,
};
