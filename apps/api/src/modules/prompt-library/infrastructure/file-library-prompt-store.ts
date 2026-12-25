import fs from 'node:fs/promises';

import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';

import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFileName } from '../../../platform/storage/exclusive-file.js';
import { fileBaseNameFrom } from '../../../platform/storage/file-base-name.js';
import { fileNameCandidates } from '../../../platform/storage/file-name-candidates.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import { createListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import { LibraryPromptUnreadableError } from '../application/library-prompt-errors.js';
import type { LibraryPromptStore } from '../application/library-prompt-store.js';
import { storedLibraryPromptDetail, writtenLibraryPromptDetail } from './library-prompt-detail-mapper.js';
import {
  parseStoredLibraryPrompt,
  type StoredLibraryPrompt,
  toStoredLibraryPromptPayload,
} from './stored-library-prompt.js';

const FILE_EXTENSION = '.json';
const ID_FALLBACK_BASE = 'prompt';

export interface FileLibraryPromptStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

type StoredReadResult =
  | { readonly kind: 'missing' }
  | { readonly kind: 'malformed' }
  | { readonly kind: 'found'; readonly modifiedAt: string; readonly stored: StoredLibraryPrompt };

function isPromptFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(FILE_EXTENSION);
}

export function createFileLibraryPromptStore({ directory, logger }: FileLibraryPromptStoreOptions): LibraryPromptStore {
  const isListed = createListedFileNameFilter({ directory, logger });
  const writes = createSerialQueue();
  const warnedMalformed = new Set<string>();

  function warnMalformed(fileName: string): void {
    if (warnedMalformed.has(fileName)) return;
    warnedMalformed.add(fileName);
    logger.warn({ directory, fileName }, 'Prompt library: skipped a prompt file that cannot be read');
  }

  function isAddressable(id: string): boolean {
    return isPromptFileName(id) && isListed(id);
  }

  async function readStored(id: string): Promise<StoredReadResult> {
    const filePath = resolveContainedFilePath(directory, id);
    let raw: string;
    let stats: Awaited<ReturnType<typeof fs.stat>>;
    try {
      [raw, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT') || hasErrnoCode(error, 'EISDIR')) return { kind: 'missing' };
      throw error;
    }
    if (!stats.isFile()) return { kind: 'missing' };

    const stored = parseStoredLibraryPrompt(raw);
    if (!stored) {
      warnMalformed(id);
      return { kind: 'malformed' };
    }
    return { kind: 'found', modifiedAt: stats.mtime.toISOString(), stored };
  }

  return {
    async listLibraryPrompts() {
      let entries: string[];
      try {
        entries = await fs.readdir(directory);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return [];
        throw error;
      }

      const prompts: LibraryPromptDetailDto[] = [];
      for (const entry of entries) {
        if (!isPromptFileName(entry) || !isListed(entry)) continue;
        let result: StoredReadResult;
        try {
          result = await readStored(entry);
        } catch (error) {
          logger.warn({ directory, error, fileName: entry }, 'Prompt library: skipped a prompt file it could not open');
          continue;
        }
        if (result.kind === 'found') {
          prompts.push(storedLibraryPromptDetail(entry, result.stored, result.modifiedAt));
        }
      }
      return prompts;
    },

    async readLibraryPrompt(id) {
      if (!isAddressable(id)) return null;
      const result = await readStored(id);
      if (result.kind === 'malformed') throw new LibraryPromptUnreadableError(id);
      return result.kind === 'found' ? storedLibraryPromptDetail(id, result.stored, result.modifiedAt) : null;
    },

    async createLibraryPrompt(fields, savedAt) {
      const written = {
        createdAt: savedAt,
        keepWorldNotes: fields.keepWorldNotes,
        name: fields.name,
        text: fields.text,
        updatedAt: savedAt,
      };
      const id = await claimFileName({
        candidates: fileNameCandidates(fileBaseNameFrom(fields.name, ID_FALLBACK_BASE), FILE_EXTENSION),
        content: jsonFileText(toStoredLibraryPromptPayload(written)),
        directory,
        logger,
      });
      return writtenLibraryPromptDetail(id, written);
    },

    updateLibraryPrompt(id, update, savedAt, guard) {
      return writes.run(async () => {
        if (!isAddressable(id)) return null;
        const result = await readStored(id);
        if (result.kind === 'missing') return null;
        if (result.kind === 'malformed') throw new LibraryPromptUnreadableError(id);

        const current = storedLibraryPromptDetail(id, result.stored, result.modifiedAt);
        guard.assertWritable(current);

        const written = {
          createdAt: result.stored.createdAt ?? savedAt,
          keepWorldNotes: update.keepWorldNotes ?? current.keepWorldNotes,
          name: update.name ?? current.name,
          text: update.text,
          updatedAt: savedAt,
        };
        await writeJsonFileAtomically(
          resolveContainedFilePath(directory, id),
          toStoredLibraryPromptPayload(written, result.stored.extraFields),
        );
        return writtenLibraryPromptDetail(id, written);
      });
    },

    deleteLibraryPrompt(id) {
      return writes.run(async () => {
        if (!isPromptFileName(id)) return false;
        try {
          await fs.unlink(resolveContainedFilePath(directory, id));
          return true;
        } catch (error) {
          if (hasErrnoCode(error, 'ENOENT')) return false;
          throw error;
        }
      });
    },
  };
}
