import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteTempName } from './atomic-write-temp-name.js';

function leaveTempFileToStartupReclaimer(): void {}

export async function writeFileAtomically(filePath: string, content: string | Buffer): Promise<void> {
  const tempPath = path.join(
    path.dirname(filePath),
    atomicWriteTempName(path.basename(filePath), process.pid, randomUUID()),
  );

  try {
    await fs.writeFile(tempPath, content);
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(leaveTempFileToStartupReclaimer);
    throw error;
  }
}

export async function writeJsonFileAtomically(filePath: string, payload: unknown): Promise<void> {
  await writeFileAtomically(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}
