import type { StoredDocument } from '../../../platform/storage/json-file-collection.js';
import { storedDocumentName } from '../../../platform/storage/stored-document-name.js';
import { trimmedTexts } from '../../../platform/storage/trimmed-texts.js';
import type { LorebookFields, LorebookRecord } from '../application/lorebook-store.js';
import type { StoredLorebook } from './stored-lorebook-schema.js';
import { mergeWorldInfoEntries, readWorldInfoEntries } from './world-info-entries.js';

export function toLorebookRecord({ createdAt, id, stored, updatedAt }: StoredDocument<StoredLorebook>): LorebookRecord {
  return {
    createdAt,
    entries: readWorldInfoEntries(stored.entries),
    id,
    name: storedDocumentName(id, stored.name),
    tags: trimmedTexts(stored.tags ?? []),
    updatedAt,
  };
}

export function toStoredLorebook(
  { entries, name, tags }: LorebookFields,
  stored?: StoredLorebook,
): Record<string, unknown> {
  return { name, tags, entries: mergeWorldInfoEntries(stored?.entries, entries) };
}
