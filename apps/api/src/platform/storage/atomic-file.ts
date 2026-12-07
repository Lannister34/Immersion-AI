import { randomUUID } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteTempName } from './atomic-write-temp-name.js';
import { jsonFileText } from './json-file-text.js';
import { renameWithTransientLockRetry } from './rename-with-retry.js';

interface WriteFailure {
  readonly error: unknown;
}

function leaveTempFileToStartupReclaimer(): void {}

async function removeTempFile(tempPath: string): Promise<void> {
  await fs.rm(tempPath, { force: true }).catch(leaveTempFileToStartupReclaimer);
}

function waitMilliseconds(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function writeAndSync(handle: FileHandle, content: string | Buffer): Promise<void> {
  await handle.writeFile(content);
  await handle.sync();
}

function failureOf(operation: Promise<void>): Promise<WriteFailure | null> {
  return operation.then(
    () => null,
    (error: unknown) => ({ error }),
  );
}

export async function writeDurableTempFile(targetPath: string, content: string | Buffer): Promise<string> {
  const tempPath = path.join(
    path.dirname(targetPath),
    atomicWriteTempName(path.basename(targetPath), process.pid, randomUUID()),
  );
  const handle = await fs.open(tempPath, 'wx');
  const writeFailure = await failureOf(writeAndSync(handle, content));
  const closeFailure = await failureOf(handle.close());
  const failure = writeFailure ?? closeFailure;

  if (failure !== null) {
    await removeTempFile(tempPath);
    throw failure.error;
  }

  return tempPath;
}

export async function writeFileAtomically(filePath: string, content: string | Buffer): Promise<void> {
  const tempPath = await writeDurableTempFile(filePath, content);

  try {
    await renameWithTransientLockRetry(tempPath, filePath, {
      platform: process.platform,
      rename: (from, to) => fs.rename(from, to),
      wait: waitMilliseconds,
    });
  } catch (error) {
    await removeTempFile(tempPath);
    throw error;
  }
}

export async function writeJsonFileAtomically(filePath: string, payload: unknown): Promise<void> {
  await writeFileAtomically(filePath, jsonFileText(payload));
}
