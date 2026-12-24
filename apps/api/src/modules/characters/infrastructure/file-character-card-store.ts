import fs from 'node:fs/promises';
import path from 'node:path';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFileName } from '../../../platform/storage/exclusive-file.js';
import { fileBaseNameFrom } from '../../../platform/storage/file-base-name.js';
import { fileNameCandidates } from '../../../platform/storage/file-name-candidates.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import { createListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import type { CharacterCardStore, CharacterCardSummary } from '../application/character-card-store.js';
import {
  avatarFileNamesOf,
  baseNameOf,
  CARD_FILE_EXTENSION,
  isAvatarFileName,
  isCardFileName,
} from './character-file-names.js';
import { migrateLegacyPngCharacterCards } from './legacy-png-card-migration.js';
import {
  type StoredCharacter,
  storedCreatedAtOf,
  toCharacterCardSummary,
  toCharacterRecord,
  toStoredCharacter,
} from './stored-character.js';

export interface FileCharacterCardStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

async function readStoredCharacter(filePath: string): Promise<StoredCharacter | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8')) as StoredCharacter;
  } catch {
    return null;
  }
}

export function createFileCharacterCardStore({ directory, logger }: FileCharacterCardStoreOptions): CharacterCardStore {
  const isListed = createListedFileNameFilter({ directory, logger });

  async function list(): Promise<CharacterCardSummary[]> {
    let entries: string[];
    try {
      entries = await fs.readdir(directory);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) {
        return [];
      }
      throw error;
    }

    const migrated = await migrateLegacyPngCharacterCards(directory, entries, isListed, logger);
    const summaries: CharacterCardSummary[] = [];

    for (const entry of [...entries, ...migrated]) {
      if (!isCardFileName(entry) || !isListed(entry)) continue;

      const filePath = path.join(directory, entry);
      let stats: Awaited<ReturnType<typeof fs.stat>>;
      try {
        stats = await fs.stat(filePath);
      } catch {
        continue;
      }
      if (!stats.isFile()) continue;

      const stored = await readStoredCharacter(filePath);
      summaries.push(toCharacterCardSummary(entry, stored, stats.mtime.toISOString()));
    }

    return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async function findSummary(id: string): Promise<CharacterCardSummary | null> {
    const summaries = await list();
    const direct = summaries.find((summary) => summary.id === id);
    if (direct) return direct;
    if (!isAvatarFileName(id)) return null;

    const migratedId = `${baseNameOf(id)}${CARD_FILE_EXTENSION}`;
    return summaries.find((summary) => summary.id === migratedId) ?? null;
  }

  return {
    list,
    findSummary,

    async read(id) {
      const summary = await findSummary(id);
      if (!summary) return null;

      const filePath = path.join(directory, summary.id);
      let stats: Awaited<ReturnType<typeof fs.stat>>;
      try {
        stats = await fs.stat(filePath);
      } catch {
        return null;
      }

      const stored = await readStoredCharacter(filePath);
      return stored ? toCharacterRecord(summary.id, stored, stats.mtime.toISOString()) : null;
    },

    async create(fields, savedAt) {
      const base = fileBaseNameFrom(fields.name, 'character');
      const id = await claimFileName({
        candidates: fileNameCandidates(base, CARD_FILE_EXTENSION),
        content: jsonFileText(toStoredCharacter(fields, savedAt, savedAt)),
        directory,
        logger,
        reservedSiblings: avatarFileNamesOf,
      });
      return { ...fields, createdAt: savedAt, id, updatedAt: savedAt };
    },

    async replace(id, fields, savedAt) {
      await fs.mkdir(directory, { recursive: true });
      const filePath = resolveContainedFilePath(directory, id);

      const createdAt = storedCreatedAtOf(await readStoredCharacter(filePath)) ?? savedAt;
      await writeJsonFileAtomically(filePath, toStoredCharacter(fields, createdAt, savedAt));

      return { ...fields, createdAt, id, updatedAt: savedAt };
    },

    async delete(id) {
      try {
        await fs.unlink(resolveContainedFilePath(directory, id));
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return false;
        throw error;
      }
      return true;
    },
  };
}
