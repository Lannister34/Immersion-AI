import fs from 'node:fs/promises';
import path from 'node:path';

import type { LorebookDetailDto, LorebookEntryDto, LorebookSummaryDto } from '@immersion/contracts/lorebooks';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFileName } from '../../../platform/storage/exclusive-file.js';
import { fileBaseNameFrom } from '../../../platform/storage/file-base-name.js';
import { fileNameCandidates } from '../../../platform/storage/file-name-candidates.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import { createListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import type { LorebookFields, LorebookStore } from '../application/lorebook-store.js';

const FILE_EXTENSION = '.json';

export interface FileLorebookStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

interface StoredLorebookEntry {
  content?: unknown;
  enabled?: unknown;
  key?: unknown;
  keys?: unknown;
  priority?: unknown;
}

interface StoredLorebook {
  createdAt?: unknown;
  entries?: unknown;
  name?: unknown;
  tags?: unknown;
  updatedAt?: unknown;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim().length > 0) items.push(entry.trim());
  }
  return items;
}

function countEntries(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value as Record<string, unknown>).length;
  return 0;
}

function toStoredLorebook(fields: LorebookFields, createdAt: string, updatedAt: string) {
  return {
    name: fields.name,
    tags: fields.tags,
    entries: fields.entries,
    createdAt,
    updatedAt,
  };
}

function savedLorebookDetail(
  id: string,
  fields: LorebookFields,
  createdAt: string,
  savedAt: string,
): LorebookDetailDto {
  return {
    createdAt,
    entries: fields.entries,
    id,
    name: fields.name,
    tags: fields.tags,
    updatedAt: savedAt,
  };
}

function readEntries(stored: StoredLorebook): LorebookEntryDto[] {
  if (Array.isArray(stored.entries)) {
    return stored.entries.flatMap((entry) => entryFromStored(entry as StoredLorebookEntry));
  }
  if (stored.entries && typeof stored.entries === 'object') {
    return Object.values(stored.entries as Record<string, unknown>).flatMap((entry) =>
      entryFromStored(entry as StoredLorebookEntry),
    );
  }
  return [];
}

function readStoredEntryKeys(stored: StoredLorebookEntry): unknown[] {
  if (Array.isArray(stored.keys)) return stored.keys;
  if (Array.isArray(stored.key)) return stored.key;
  if (typeof stored.key === 'string') return [stored.key];
  return [];
}

function entryFromStored(stored: StoredLorebookEntry | null | undefined): LorebookEntryDto[] {
  if (!stored || typeof stored !== 'object') return [];
  const cleanKeys: string[] = [];
  for (const key of readStoredEntryKeys(stored)) {
    if (typeof key === 'string' && key.trim().length > 0) cleanKeys.push(key.trim());
  }
  const content = typeof stored.content === 'string' ? stored.content : '';
  const enabled = stored.enabled !== false;
  const priority =
    typeof stored.priority === 'number' && Number.isFinite(stored.priority) ? Math.trunc(stored.priority) : 0;
  return [
    {
      content,
      enabled,
      keys: cleanKeys,
      priority,
    },
  ];
}

function detailFromStored(id: string, stored: StoredLorebook, fallbackUpdatedAt: string): LorebookDetailDto {
  return {
    createdAt: asString(stored.createdAt),
    entries: readEntries(stored),
    id,
    name: asString(stored.name) ?? path.basename(id, path.extname(id)),
    tags: asStringArray(stored.tags),
    updatedAt: asString(stored.updatedAt) ?? fallbackUpdatedAt,
  };
}

export function createFileLorebookStore({ directory, logger }: FileLorebookStoreOptions): LorebookStore {
  const isListed = createListedFileNameFilter({ directory, logger });

  function resolveLorebookFilePath(id: string): string {
    return resolveContainedFilePath(directory, id);
  }

  async function writeLorebook(id: string, fields: LorebookFields, savedAt: string): Promise<LorebookDetailDto> {
    await fs.mkdir(directory, { recursive: true });
    const filePath = resolveLorebookFilePath(id);

    let existing: StoredLorebook | null = null;
    try {
      existing = JSON.parse(await fs.readFile(filePath, 'utf8')) as StoredLorebook;
    } catch {
      existing = null;
    }
    const createdAt = asString(existing?.createdAt) ?? savedAt;

    await writeJsonFileAtomically(filePath, toStoredLorebook(fields, createdAt, savedAt));

    return savedLorebookDetail(id, fields, createdAt, savedAt);
  }

  return {
    async listLorebooks() {
      let entries: string[];
      try {
        entries = await fs.readdir(directory);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return [];
        throw error;
      }

      const summaries: LorebookSummaryDto[] = [];
      for (const entry of entries) {
        if (!entry.toLowerCase().endsWith('.json') || !isListed(entry)) continue;
        const filePath = path.join(directory, entry);
        let raw: string;
        let stats: Awaited<ReturnType<typeof fs.stat>>;
        try {
          [raw, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
        } catch {
          continue;
        }
        if (!stats.isFile()) continue;

        let parsed: StoredLorebook;
        try {
          parsed = JSON.parse(raw) as StoredLorebook;
        } catch {
          continue;
        }
        const name = asString(parsed.name) ?? path.basename(entry, path.extname(entry));
        summaries.push({
          entryCount: countEntries(parsed.entries),
          id: entry,
          name,
          tags: asStringArray(parsed.tags),
          updatedAt: stats.mtime.toISOString(),
        });
      }

      return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    },

    async readLorebookDetail(id) {
      if (!isListed(id)) return null;
      const filePath = resolveLorebookFilePath(id);
      let raw: string;
      let stats: Awaited<ReturnType<typeof fs.stat>>;
      try {
        [raw, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return null;
        throw error;
      }
      if (!stats.isFile()) return null;

      let parsed: StoredLorebook;
      try {
        parsed = JSON.parse(raw) as StoredLorebook;
      } catch {
        return null;
      }
      return detailFromStored(id, parsed, stats.mtime.toISOString());
    },

    async createLorebook(fields, savedAt) {
      const base = fileBaseNameFrom(fields.name, 'lorebook');
      const id = await claimFileName({
        candidates: fileNameCandidates(base, FILE_EXTENSION),
        content: jsonFileText(toStoredLorebook(fields, savedAt, savedAt)),
        directory,
        logger,
      });
      return savedLorebookDetail(id, fields, savedAt, savedAt);
    },

    writeLorebook,

    async deleteLorebook(id) {
      try {
        await fs.unlink(resolveLorebookFilePath(id));
        return true;
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return false;
        throw error;
      }
    },
  };
}
