import fs from 'node:fs/promises';

import { hasErrnoCode } from '../errno.js';
import type { LogPort } from '../logging/log-port.js';
import { writeDurableTempFile } from './atomic-file.js';
import { resolveContainedFilePath } from './contained-path.js';
import { linkOrCopyFile } from './link-or-copy-file.js';

export interface FileNameClaim {
  readonly directory: string;
  readonly candidates: readonly string[];
  readonly content: string | Buffer;
  readonly reservedSiblings?: (candidate: string) => readonly string[];
  readonly logger: LogPort;
}

interface ResolvedCandidate {
  readonly name: string;
  readonly filePath: string;
  readonly siblingPaths: readonly string[];
}

export class FileNameUnavailableError extends Error {
  constructor(directory: string, fileName: string) {
    super(`No free file name for ${fileName} in ${directory}`);
    this.name = 'FileNameUnavailableError';
  }
}

function resolveCandidates({ directory, candidates, reservedSiblings }: FileNameClaim): ResolvedCandidate[] {
  return candidates.map((name) => ({
    filePath: resolveContainedFilePath(directory, name),
    name,
    siblingPaths: (reservedSiblings?.(name) ?? []).map((sibling) => resolveContainedFilePath(directory, sibling)),
  }));
}

async function isAnyPathTaken(filePaths: readonly string[]): Promise<boolean> {
  for (const filePath of filePaths) {
    try {
      await fs.lstat(filePath);
      return true;
    } catch (error) {
      if (!hasErrnoCode(error, 'ENOENT')) throw error;
    }
  }
  return false;
}

async function claimFirstFree(tempPath: string, candidates: readonly ResolvedCandidate[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (await isAnyPathTaken(candidate.siblingPaths)) continue;
    try {
      await linkOrCopyFile(tempPath, candidate.filePath);
      return candidate.name;
    } catch (error) {
      if (!hasErrnoCode(error, 'EEXIST')) throw error;
    }
  }
  return null;
}

export async function claimFreeFileName(claim: FileNameClaim): Promise<string | null> {
  const candidates = resolveCandidates(claim);
  const [first] = candidates;
  if (first === undefined) return null;

  await fs.mkdir(claim.directory, { recursive: true });
  const tempPath = await writeDurableTempFile(first.filePath, claim.content);

  try {
    return await claimFirstFree(tempPath, candidates);
  } finally {
    await fs.rm(tempPath, { force: true }).catch((error: unknown) => {
      claim.logger.warn(
        { err: error, path: tempPath },
        'Failed to remove a temporary file after claiming a file name; the startup sweep will reclaim it',
      );
    });
  }
}

export async function claimFileName(claim: FileNameClaim): Promise<string> {
  const claimed = await claimFreeFileName(claim);
  if (claimed === null) throw new FileNameUnavailableError(claim.directory, claim.candidates[0] ?? '');
  return claimed;
}
