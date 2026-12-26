import fs from 'node:fs/promises';

import type { z } from 'zod';

import type { Clock } from '../clock/clock.js';
import type { KeyedSerialQueue } from '../concurrency/keyed-serial-queue.js';
import { hasErrnoCode } from '../errno.js';
import type { LogPort } from '../logging/log-port.js';
import { writeJsonFileAtomically } from './atomic-file.js';
import { boundedJsonFileText } from './bounded-json-file-text.js';
import { resolveContainedFilePath } from './contained-path.js';
import { claimFileName } from './exclusive-file.js';
import { fileBaseNameFrom } from './file-base-name.js';
import { fileNameCandidates } from './file-name-candidates.js';
import { decodeJsonFile } from './json-file-decoding.js';
import type { JsonFileImportRefusal } from './json-file-import-refusal.js';
import { jsonFileText } from './json-file-text.js';
import { createListedFileNameFilter } from './listed-file-name-filter.js';
import { nonBlankText } from './non-blank-text.js';
import { createSkippedFileLog } from './skipped-file-log.js';
import { storedDocumentName } from './stored-document-name.js';

const FILE_EXTENSION = '.json';

type FileContent = Readonly<Record<string, unknown>>;

export interface StoredDocument<T> {
  readonly id: string;
  readonly stored: T;
  readonly createdAt: string | null;
  readonly updatedAt: string;
}

export type StoredDocumentRead<T> =
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged' }
  | { readonly kind: 'found'; readonly document: StoredDocument<T> };

export interface JsonFileImport {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export type JsonFileImportResult<T> =
  | { readonly kind: 'refused'; readonly refusal: JsonFileImportRefusal }
  | { readonly kind: 'created'; readonly document: StoredDocument<T> };

export interface JsonFileCollectionOptions<T> {
  readonly directory: string;
  readonly storedSchema: z.ZodType<T>;
  readonly fallbackBaseName: string;
  readonly clock: Clock;
  readonly logger: LogPort;
  readonly writeQueue: KeyedSerialQueue<string>;
  readonly reservedSiblings?: (fileName: string) => readonly string[];
}

export interface JsonFileCollection<T> {
  list(): Promise<StoredDocument<T>[]>;
  has(id: string): Promise<boolean>;
  read(id: string): Promise<StoredDocumentRead<T>>;
  create(name: string, fields: FileContent): Promise<StoredDocument<T>>;
  importFile(file: JsonFileImport): Promise<JsonFileImportResult<T>>;
  update(id: string, change: (current: T) => FileContent): Promise<StoredDocumentRead<T>>;
  delete(id: string): Promise<boolean>;
}

type FileRead<T> =
  | Exclude<StoredDocumentRead<T>, { readonly kind: 'found' }>
  | { readonly kind: 'found'; readonly document: StoredDocument<T>; readonly content: FileContent };

interface NewDocument<T> {
  readonly content: FileContent;
  readonly stored: T;
  readonly savedAt: Date;
}

function isJsonFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(FILE_EXTENSION);
}

function newestFirst(left: StoredDocument<unknown>, right: StoredDocument<unknown>): number {
  if (left.updatedAt === right.updatedAt) return 0;
  return left.updatedAt < right.updatedAt ? 1 : -1;
}

export function createJsonFileCollection<T>({
  clock,
  directory,
  fallbackBaseName,
  logger,
  reservedSiblings = () => [],
  storedSchema,
  writeQueue,
}: JsonFileCollectionOptions<T>): JsonFileCollection<T> {
  const isListed = createListedFileNameFilter({ directory, logger });
  const skippedFiles = createSkippedFileLog({ directory, logger });

  function isOwnId(id: string): boolean {
    return isListed(id) && isJsonFileName(id);
  }

  function inWriteOrder<R>(id: string, operation: () => Promise<R>): Promise<R> {
    return writeQueue.run(id.toLowerCase(), operation);
  }

  function documentOf(id: string, content: FileContent, stored: T, modifiedAt: Date): StoredDocument<T> {
    return {
      createdAt: nonBlankText(content.createdAt),
      id,
      stored,
      updatedAt: nonBlankText(content.updatedAt) ?? modifiedAt.toISOString(),
    };
  }

  async function readFile(id: string): Promise<FileRead<T>> {
    const filePath = resolveContainedFilePath(directory, id);
    let bytes: Buffer;
    let modifiedAt: Date;
    try {
      const stats = await fs.stat(filePath);
      if (!stats.isFile()) return { kind: 'missing' };
      modifiedAt = stats.mtime;
      bytes = await fs.readFile(filePath);
    } catch (error) {
      if (hasErrnoCode(error, 'ENOENT')) return { kind: 'missing' };
      throw error;
    }

    const decoding = decodeJsonFile(bytes, storedSchema);
    if (decoding.kind === 'damaged') {
      skippedFiles.warnDamaged(id, decoding.damage, modifiedAt.getTime());
      return { kind: 'damaged' };
    }

    skippedFiles.forget(id);
    const { content, stored } = decoding;
    return { content, document: documentOf(id, content, stored, modifiedAt), kind: 'found' };
  }

  async function readListedDocument(id: string): Promise<StoredDocument<T> | null> {
    try {
      const result = await readFile(id);
      return result.kind === 'found' ? result.document : null;
    } catch (error) {
      skippedFiles.warnUnopened(id, error);
      return null;
    }
  }

  function newDocument(fields: FileContent): NewDocument<T> {
    const savedAt = clock.now();
    const timestamp = savedAt.toISOString();
    const content = { ...fields, createdAt: timestamp, updatedAt: timestamp };
    return { content, savedAt, stored: storedSchema.parse(content) };
  }

  async function saveNewDocument(
    name: string,
    { content, savedAt, stored }: NewDocument<T>,
    text: string,
  ): Promise<StoredDocument<T>> {
    const id = await claimFileName({
      candidates: fileNameCandidates(fileBaseNameFrom(name, fallbackBaseName), FILE_EXTENSION),
      content: text,
      directory,
      logger,
      reservedSiblings,
    });
    return documentOf(id, content, stored, savedAt);
  }

  return {
    async list() {
      let fileNames: string[];
      try {
        fileNames = await fs.readdir(directory);
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return [];
        throw error;
      }

      const documents: StoredDocument<T>[] = [];
      for (const fileName of fileNames.filter((name) => isJsonFileName(name) && isListed(name))) {
        const document = await readListedDocument(fileName);
        if (document) documents.push(document);
      }
      return documents.sort(newestFirst);
    },

    async has(id) {
      if (!isOwnId(id)) return false;

      try {
        return (await fs.stat(resolveContainedFilePath(directory, id))).isFile();
      } catch (error) {
        if (hasErrnoCode(error, 'ENOENT')) return false;
        throw error;
      }
    },

    async read(id) {
      if (!isOwnId(id)) return { kind: 'missing' };

      const result = await readFile(id);
      return result.kind === 'found' ? { document: result.document, kind: 'found' } : result;
    },

    async create(name, fields) {
      const document = newDocument(fields);
      return saveNewDocument(name, document, jsonFileText(document.content));
    },

    async importFile({ bytes, fileName }) {
      if (bytes.length === 0) return { kind: 'refused', refusal: 'empty' };

      const decoding = decodeJsonFile(bytes, storedSchema);
      if (decoding.kind === 'damaged') return { kind: 'refused', refusal: decoding.damage };

      const name = storedDocumentName(fileName, decoding.content.name);
      const document = newDocument({ ...decoding.content, name });
      const bounded = boundedJsonFileText(document.content);
      if (bounded.kind === 'overrun') return { kind: 'refused', refusal: bounded.overrun };

      return { document: await saveNewDocument(name, document, bounded.text), kind: 'created' };
    },

    async update(id, change) {
      if (!isOwnId(id)) return { kind: 'missing' };

      return inWriteOrder(id, async () => {
        const current = await readFile(id);
        if (current.kind !== 'found') return current;

        const savedAt = clock.now();
        const timestamp = savedAt.toISOString();
        const content = {
          ...current.content,
          ...change(current.document.stored),
          createdAt: current.document.createdAt ?? timestamp,
          updatedAt: timestamp,
        };
        const stored = storedSchema.parse(content);
        await writeJsonFileAtomically(resolveContainedFilePath(directory, id), content);
        return { document: documentOf(id, content, stored, savedAt), kind: 'found' };
      });
    },

    async delete(id) {
      if (!isOwnId(id)) return false;

      return inWriteOrder(id, async () => {
        try {
          await fs.unlink(resolveContainedFilePath(directory, id));
        } catch (error) {
          if (hasErrnoCode(error, 'ENOENT')) return false;
          throw error;
        }
        skippedFiles.forget(id);
        return true;
      });
    },
  };
}
