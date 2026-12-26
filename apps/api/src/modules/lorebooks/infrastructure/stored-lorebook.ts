import type { StoredDocument } from '../../../platform/storage/json-file-collection.js';
import { storedDocumentName } from '../../../platform/storage/stored-document-name.js';
import { isStoredObject } from '../../../platform/storage/stored-object.js';
import { trimmedTexts } from '../../../platform/storage/trimmed-texts.js';
import type { LorebookEntryFields, LorebookFields, LorebookRecord } from '../application/lorebook-store.js';
import type { StoredLorebook } from './stored-lorebook-schema.js';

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
    name: storedDocumentName(id, stored.name),
    tags: trimmedTexts(stored.tags ?? []),
    updatedAt,
  };
}

export function toStoredLorebook({ entries, name, tags }: LorebookFields): Record<string, unknown> {
  return { name, tags, entries };
}
