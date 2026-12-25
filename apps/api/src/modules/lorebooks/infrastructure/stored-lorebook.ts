import path from 'node:path';

import type { StoredDocument } from '../../../platform/storage/json-file-collection.js';
import { nonBlankText } from '../../../platform/storage/non-blank-text.js';
import { isStoredObject } from '../../../platform/storage/stored-object.js';
import type { LorebookEntryFields, LorebookFields, LorebookRecord } from '../application/lorebook-store.js';
import type { StoredLorebook } from './stored-lorebook-schema.js';

function trimmedTexts(values: readonly unknown[]): string[] {
  return values.flatMap((value) => {
    const text = nonBlankText(value);
    return text === null ? [] : [text.trim()];
  });
}

function storedKeysOf(entry: Record<string, unknown>): readonly unknown[] {
  if (Array.isArray(entry.keys)) return entry.keys;
  if (Array.isArray(entry.key)) return entry.key;
  return [entry.key];
}

function toEntryFields(entry: Record<string, unknown>): LorebookEntryFields {
  return {
    content: typeof entry.content === 'string' ? entry.content : '',
    enabled: entry.enabled !== false,
    keys: trimmedTexts(storedKeysOf(entry)),
    priority: typeof entry.priority === 'number' && Number.isFinite(entry.priority) ? Math.trunc(entry.priority) : 0,
  };
}

export function toLorebookRecord({ createdAt, id, stored, updatedAt }: StoredDocument<StoredLorebook>): LorebookRecord {
  return {
    createdAt,
    entries: Object.values(stored.entries ?? [])
      .filter(isStoredObject)
      .map(toEntryFields),
    id,
    name: nonBlankText(stored.name) ?? path.basename(id, path.extname(id)),
    tags: trimmedTexts(stored.tags ?? []),
    updatedAt,
  };
}

export function toStoredLorebook({ entries, name, tags }: LorebookFields): Record<string, unknown> {
  return { name, tags, entries };
}
