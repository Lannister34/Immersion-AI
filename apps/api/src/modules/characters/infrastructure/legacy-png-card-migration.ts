import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';

import { errnoCodeOf, hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFreeFileName } from '../../../platform/storage/exclusive-file.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import { createListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import { createSkippedFileLog } from '../../../platform/storage/skipped-file-log.js';
import {
  InvalidCharacterCardError,
  type PngCharacterCard,
  pngCarriesCharacterCard,
  readPngCharacterCard,
} from '../domain/png-character-card.js';
import { baseNameOf, CARD_FILE_EXTENSION, isCardFileName, isPngFileName } from './character-file-names.js';
import { toStoredCharacter } from './stored-character.js';

export interface LegacyPngCardMigrationOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

export interface LegacyPngCardMigration {
  migrateAll(): Promise<void>;
  migrateOne(pngName: string): Promise<void>;
}

interface PngFile {
  readonly bytes: Buffer;
  readonly stats: Stats;
}

function fileStateOf({ mtimeMs, size }: Stats): string {
  return `${mtimeMs}:${size}`;
}

function cardIdOf(pngName: string): string {
  return `${baseNameOf(pngName)}${CARD_FILE_EXTENSION}`;
}

export function createLegacyPngCardMigration({
  directory,
  logger,
}: LegacyPngCardMigrationOptions): LegacyPngCardMigration {
  const isListed = createListedFileNameFilter({ directory, logger });
  const unopenedFiles = createSkippedFileLog({ directory, logger });
  const imagesWithoutCard = new Map<string, string>();
  const failedImages = new Map<string, string>();

  async function isCardNameTaken(cardId: string): Promise<boolean> {
    try {
      await fs.stat(resolveContainedFilePath(directory, cardId));
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) return false;
      unopenedFiles.warnUnopened(cardId, error);
      return true;
    }
    unopenedFiles.forget(cardId);
    return true;
  }

  async function readUncheckedPng(pngName: string): Promise<PngFile | null> {
    const pngPath = resolveContainedFilePath(directory, pngName);
    try {
      const stats = await fs.stat(pngPath);
      if (!stats.isFile() || imagesWithoutCard.get(pngName) === fileStateOf(stats)) return null;
      const bytes = await fs.readFile(pngPath);
      unopenedFiles.forget(pngName);
      return { bytes, stats };
    } catch (error) {
      if (!hasErrnoCode(error, 'ENOENT')) unopenedFiles.warnUnopened(pngName, error);
      return null;
    }
  }

  function readCard(pngName: string, bytes: Buffer): PngCharacterCard | null {
    if (!pngCarriesCharacterCard(bytes)) return null;
    try {
      return readPngCharacterCard(bytes);
    } catch (error) {
      if (!(error instanceof InvalidCharacterCardError)) throw error;
      logger.warn(
        { directory, fileName: pngName, reason: error.message },
        'Character migration: the character card inside an image is damaged; the image is left as it is',
      );
      return null;
    }
  }

  async function migrateOne(pngName: string): Promise<void> {
    const cardId = cardIdOf(pngName);
    if (!isListed(pngName, cardId) || (await isCardNameTaken(cardId))) return;

    const png = await readUncheckedPng(pngName);
    if (!png) return;

    const card = readCard(pngName, png.bytes);
    if (!card) {
      imagesWithoutCard.set(pngName, fileStateOf(png.stats));
      return;
    }

    const savedAt = png.stats.mtime.toISOString();
    await claimFreeFileName({
      candidates: [cardId],
      content: jsonFileText({ ...toStoredCharacter(card), createdAt: savedAt, updatedAt: savedAt }),
      directory,
      logger,
    });
    failedImages.delete(pngName);
  }

  async function migrateListed(pngName: string): Promise<void> {
    try {
      await migrateOne(pngName);
    } catch (error) {
      const cause = errnoCodeOf(error) ?? String(error);
      if (failedImages.get(pngName) === cause) return;
      failedImages.set(pngName, cause);
      logger.warn(
        { directory, err: error, fileName: pngName },
        'Character migration: failed for this image; it is left as it is and tried again with the next list',
      );
    }
  }

  async function listFileNames(): Promise<string[]> {
    try {
      return await fs.readdir(directory);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) return [];
      throw error;
    }
  }

  return {
    migrateOne,

    async migrateAll() {
      const fileNames = await listFileNames();
      const cardBaseNames = new Set(fileNames.filter(isCardFileName).map(baseNameOf));
      const candidates = new Set(
        fileNames.filter((name) => isPngFileName(name) && !cardBaseNames.has(baseNameOf(name))),
      );

      for (const remembered of [imagesWithoutCard, failedImages]) {
        for (const pngName of remembered.keys()) {
          if (!candidates.has(pngName)) remembered.delete(pngName);
        }
      }
      for (const pngName of candidates) await migrateListed(pngName);
    },
  };
}
