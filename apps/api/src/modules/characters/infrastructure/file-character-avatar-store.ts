import type { Stats } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import fs from 'node:fs/promises';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import type { CharacterAvatarStore } from '../application/character-avatar-store.js';
import { avatarFileNamesOf, baseNameOf, isAvatarFileName } from './character-file-names.js';

const OPEN_ATTEMPTS = 3;

export interface FileCharacterAvatarStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

interface AvatarImage {
  readonly filePath: string;
  readonly stats: Stats;
}

function versionFrom(stats: Stats): number {
  return Math.max(0, Math.trunc(stats.mtimeMs));
}

function caseFolded(fileName: string): string {
  return fileName.toUpperCase();
}

async function removeIfPresent(filePath: string): Promise<boolean> {
  try {
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) return false;
    throw error;
  }
}

export function createFileCharacterAvatarStore({
  directory,
  logger,
}: FileCharacterAvatarStoreOptions): CharacterAvatarStore {
  const changes = createKeyedSerialQueue<string>();

  function inChangeOrder<T>(characterId: string, change: () => Promise<T>): Promise<T> {
    return changes.run(caseFolded(baseNameOf(characterId)), change);
  }

  function candidatePathsOf(characterId: string): string[] {
    return avatarFileNamesOf(characterId).map((name) => resolveContainedFilePath(directory, name));
  }

  async function findImage(characterId: string, filePath: string): Promise<AvatarImage | null> {
    try {
      const stats = await fs.stat(filePath);
      return stats.isFile() ? { filePath, stats } : null;
    } catch (error) {
      if (!hasErrnoCode(error, 'ENOENT')) {
        logger.warn(
          { characterId, err: error, path: filePath },
          'Character avatar: failed to read an avatar candidate; skipping it',
        );
      }
      return null;
    }
  }

  async function findNewestImage(characterId: string, filePaths: readonly string[]): Promise<AvatarImage | null> {
    let newest: AvatarImage | null = null;
    for (const filePath of filePaths) {
      const image = await findImage(characterId, filePath);
      if (image && (!newest || image.stats.mtimeMs > newest.stats.mtimeMs)) newest = image;
    }
    return newest;
  }

  async function openNewestImage(characterId: string): Promise<FileHandle | null> {
    for (let attempt = 1; ; attempt += 1) {
      const image = await findNewestImage(characterId, candidatePathsOf(characterId));
      if (!image) return null;
      try {
        return await fs.open(image.filePath, 'r');
      } catch (error) {
        if (!hasErrnoCode(error, 'ENOENT') || attempt === OPEN_ATTEMPTS) throw error;
      }
    }
  }

  async function listImageFileNames(): Promise<string[]> {
    try {
      return (await fs.readdir(directory)).filter(isAvatarFileName);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) return [];
      throw error;
    }
  }

  return {
    async versionOf(characterId) {
      const image = await findNewestImage(characterId, candidatePathsOf(characterId));
      return image && versionFrom(image.stats);
    },

    async versionsOf(characterIds) {
      const present = new Set((await listImageFileNames()).map(caseFolded));
      const versions = new Map<string, number>();
      for (const characterId of characterIds) {
        const filePaths = avatarFileNamesOf(characterId)
          .filter((name) => present.has(caseFolded(name)))
          .map((name) => resolveContainedFilePath(directory, name));
        const image = await findNewestImage(characterId, filePaths);
        if (image) versions.set(characterId, versionFrom(image.stats));
      }
      return versions;
    },

    async read(characterId) {
      const handle = await openNewestImage(characterId);
      if (!handle) return null;
      try {
        const version = versionFrom(await handle.stat());
        return { bytes: await handle.readFile(), version };
      } finally {
        await handle.close();
      }
    },

    write: (characterId, bytes, extension) =>
      inChangeOrder(characterId, async () => {
        const targetPath = resolveContainedFilePath(directory, `${baseNameOf(characterId)}${extension}`);
        await fs.mkdir(directory, { recursive: true });
        await writeFileAtomically(targetPath, bytes);

        for (const filePath of candidatePathsOf(characterId)) {
          if (filePath === targetPath) continue;
          try {
            await removeIfPresent(filePath);
          } catch (error) {
            logger.warn(
              { characterId, err: error, path: filePath },
              'Character avatar: failed to remove the image a new one replaced; the newest image is served',
            );
          }
        }
      }),

    delete: (characterId) =>
      inChangeOrder(characterId, async () => {
        let removed = false;
        for (const filePath of candidatePathsOf(characterId)) {
          if (await removeIfPresent(filePath)) removed = true;
        }
        return removed;
      }),
  };
}
