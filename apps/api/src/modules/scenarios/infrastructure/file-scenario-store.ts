import fs from 'node:fs/promises';
import path from 'node:path';

import type { ScenarioDetailDto, ScenarioSummaryDto } from '@immersion/contracts/scenarios';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { resolveContainedFilePath } from '../../../platform/storage/contained-path.js';
import { claimFileName } from '../../../platform/storage/exclusive-file.js';
import { fileBaseNameFrom } from '../../../platform/storage/file-base-name.js';
import { fileNameCandidates } from '../../../platform/storage/file-name-candidates.js';
import { jsonFileText } from '../../../platform/storage/json-file-text.js';
import { createListedFileNameFilter } from '../../../platform/storage/listed-file-name-filter.js';
import type { ScenarioFields, ScenarioStore } from '../application/scenario-store.js';

const FILE_EXTENSION = '.json';

export interface FileScenarioStoreOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

interface StoredScenario {
  concept?: unknown;
  content?: unknown;
  createdAt?: unknown;
  firstMessage?: unknown;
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
    if (typeof entry === 'string' && entry.trim().length > 0) {
      items.push(entry.trim());
    }
  }
  return items;
}

function summaryFromStored(id: string, stored: StoredScenario, fallbackUpdatedAt: string): ScenarioSummaryDto {
  const name = asString(stored.name) ?? path.basename(id, path.extname(id));
  const concept = asString(stored.concept);
  const content = asString(stored.content);
  const preview = concept ?? (content ? content.slice(0, 240) : null);

  return {
    concept,
    createdAt: asString(stored.createdAt),
    id,
    name,
    preview,
    tags: asStringArray(stored.tags),
    updatedAt: asString(stored.updatedAt) ?? fallbackUpdatedAt,
  };
}

function toStoredScenario(fields: ScenarioFields, createdAt: string, updatedAt: string) {
  return {
    name: fields.name,
    content: fields.content,
    concept: fields.concept,
    firstMessage: fields.firstMessage,
    tags: fields.tags,
    createdAt,
    updatedAt,
  };
}

function savedScenarioDetail(
  id: string,
  fields: ScenarioFields,
  createdAt: string,
  savedAt: string,
): ScenarioDetailDto {
  return {
    concept: fields.concept,
    content: fields.content,
    createdAt,
    firstMessage: fields.firstMessage,
    id,
    name: fields.name,
    tags: fields.tags,
    updatedAt: savedAt,
  };
}

function detailFromStored(id: string, stored: StoredScenario, fallbackUpdatedAt: string): ScenarioDetailDto {
  return {
    concept: asString(stored.concept) ?? '',
    content: asString(stored.content) ?? '',
    createdAt: asString(stored.createdAt),
    firstMessage: asString(stored.firstMessage) ?? '',
    id,
    name: asString(stored.name) ?? path.basename(id, path.extname(id)),
    tags: asStringArray(stored.tags),
    updatedAt: asString(stored.updatedAt) ?? fallbackUpdatedAt,
  };
}

export function createFileScenarioStore({ directory, logger }: FileScenarioStoreOptions): ScenarioStore {
  const isListed = createListedFileNameFilter({ directory, logger });

  function resolveScenarioFilePath(id: string): string {
    return resolveContainedFilePath(directory, id);
  }

  async function writeScenario(id: string, fields: ScenarioFields, savedAt: string): Promise<ScenarioDetailDto> {
    await fs.mkdir(directory, { recursive: true });
    const filePath = resolveScenarioFilePath(id);

    let existing: StoredScenario | null = null;
    try {
      existing = JSON.parse(await fs.readFile(filePath, 'utf8')) as StoredScenario;
    } catch {
      existing = null;
    }
    const createdAt = asString(existing?.createdAt) ?? savedAt;

    await writeJsonFileAtomically(filePath, toStoredScenario(fields, createdAt, savedAt));

    return savedScenarioDetail(id, fields, createdAt, savedAt);
  }

  return {
    async listScenarios() {
      let entries: string[];
      try {
        entries = await fs.readdir(directory);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) {
          return [];
        }
        throw error;
      }

      const summaries: ScenarioSummaryDto[] = [];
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

        let parsed: StoredScenario;
        try {
          parsed = JSON.parse(raw) as StoredScenario;
        } catch {
          continue;
        }
        summaries.push(summaryFromStored(entry, parsed, stats.mtime.toISOString()));
      }

      return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    },

    async readScenarioDetail(id) {
      if (!isListed(id)) return null;
      const filePath = resolveScenarioFilePath(id);
      let raw: string;
      let stats: Awaited<ReturnType<typeof fs.stat>>;
      try {
        [raw, stats] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return null;
        throw error;
      }
      if (!stats.isFile()) return null;

      let parsed: StoredScenario;
      try {
        parsed = JSON.parse(raw) as StoredScenario;
      } catch {
        return null;
      }
      return detailFromStored(id, parsed, stats.mtime.toISOString());
    },

    async createScenario(fields, savedAt) {
      const base = fileBaseNameFrom(fields.name, 'scenario');
      const id = await claimFileName({
        candidates: fileNameCandidates(base, FILE_EXTENSION),
        content: jsonFileText(toStoredScenario(fields, savedAt, savedAt)),
        directory,
        logger,
      });
      return savedScenarioDetail(id, fields, savedAt, savedAt);
    },

    writeScenario,

    async deleteScenario(id) {
      try {
        await fs.unlink(resolveScenarioFilePath(id));
        return true;
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return false;
        throw error;
      }
    },
  };
}
