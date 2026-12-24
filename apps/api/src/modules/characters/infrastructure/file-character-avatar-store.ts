import fs from 'node:fs/promises';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import type { CharacterAvatarStore } from '../application/character-avatar-store.js';
import { avatarFileNamesOf, baseNameOf } from './character-file-names.js';

export interface FileCharacterAvatarStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

export function createFileCharacterAvatarStore({
  directory,
  logger,
}: FileCharacterAvatarStoreOptions): CharacterAvatarStore {
  function candidatePathsOf(characterId: string): string[] {
    return avatarFileNamesOf(characterId).map((name) => resolveContainedFilePath(directory, name));
  }

  async function findAvatarFilePath(characterId: string): Promise<string | null> {
    for (const candidate of candidatePathsOf(characterId)) {
      try {
        const stats = await fs.stat(candidate);
        if (stats.isFile()) return candidate;
      } catch (error) {
        if (!hasErrnoCode(error, 'ENOENT')) {
          logger.warn(
            { characterId, err: error, path: candidate },
            'Character avatar: failed to read an avatar candidate; skipping it',
          );
        }
      }
    }
    return null;
  }

  return {
    async versionOf(characterId) {
      const avatarFilePath = await findAvatarFilePath(characterId);
      if (!avatarFilePath) return null;
      try {
        return Math.trunc((await fs.stat(avatarFilePath)).mtimeMs);
      } catch {
        return null;
      }
    },

    async read(characterId) {
      const avatarFilePath = await findAvatarFilePath(characterId);
      return avatarFilePath ? fs.readFile(avatarFilePath) : null;
    },

    async write(characterId, bytes, extension) {
      await fs.mkdir(directory, { recursive: true });
      const targetPath = resolveContainedFilePath(directory, `${baseNameOf(characterId)}${extension}`);
      for (const candidate of candidatePathsOf(characterId)) {
        if (candidate === targetPath) continue;
        await fs.rm(candidate, { force: true });
      }
      await writeFileAtomically(targetPath, bytes);
    },

    async delete(characterId) {
      let removed = false;
      for (const candidate of candidatePathsOf(characterId)) {
        try {
          await fs.unlink(candidate);
          removed = true;
        } catch (error) {
          if (!hasErrnoCode(error, 'ENOENT')) throw error;
        }
      }
      return removed;
    },
  };
}
