import fs from 'node:fs/promises';
import path from 'node:path';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFreeFileName } from '../../../platform/storage/exclusive-file.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import type { ListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import {
  InvalidCharacterCardError,
  type PngCharacterCard,
  pngCarriesCharacterCard,
  readPngCharacterCard,
} from '../domain/png-character-card.js';
import { baseNameOf, CARD_FILE_EXTENSION, isCardFileName } from './character-file-names.js';
import { toStoredCharacter } from './stored-character.js';

async function isCardNameTaken(directory: string, jsonEntry: string, logger: LogPort): Promise<boolean> {
  const cardPath = resolveContainedFilePath(directory, jsonEntry);
  try {
    await fs.stat(cardPath);
    return true;
  } catch (error) {
    if (hasErrnoCode(error, 'ENOENT')) return false;
    logger.warn(
      { err: error, path: cardPath },
      'Character migration: failed to check whether a card already exists; skipping its image',
    );
    return true;
  }
}

export async function migrateLegacyPngCharacterCards(
  directory: string,
  entries: string[],
  isListed: ListedFileNameFilter,
  logger: LogPort,
): Promise<string[]> {
  const jsonBaseNames = new Set(entries.filter(isCardFileName).map(baseNameOf));
  const created: string[] = [];

  for (const entry of entries) {
    if (!entry.toLowerCase().endsWith('.png')) continue;
    const base = baseNameOf(entry);
    if (jsonBaseNames.has(base)) continue;
    const jsonEntry = `${base}${CARD_FILE_EXTENSION}`;
    if (!isListed(entry, jsonEntry)) continue;
    if (await isCardNameTaken(directory, jsonEntry, logger)) continue;

    const filePath = path.join(directory, entry);
    let stats: Awaited<ReturnType<typeof fs.stat>>;
    let buffer: Buffer;
    try {
      stats = await fs.stat(filePath);
      if (!stats.isFile()) continue;
      buffer = await fs.readFile(filePath);
    } catch {
      continue;
    }
    if (!pngCarriesCharacterCard(buffer)) continue;

    let card: PngCharacterCard;
    try {
      card = readPngCharacterCard(buffer);
    } catch (error) {
      if (error instanceof InvalidCharacterCardError) continue;
      throw error;
    }

    const savedAt = stats.mtime.toISOString();
    const claimed = await claimFreeFileName({
      candidates: [jsonEntry],
      content: jsonFileText(
        toStoredCharacter(
          {
            description: card.description,
            exampleDialogue: card.exampleDialogue,
            firstMessage: card.firstMessage,
            name: card.name,
            personality: card.personality,
            scenario: card.scenario,
            systemPrompt: card.systemPrompt,
            tags: [...card.tags],
          },
          savedAt,
          savedAt,
        ),
      ),
      directory,
      logger,
    });
    created.push(claimed ?? jsonEntry);
  }

  return created;
}
