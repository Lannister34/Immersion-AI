import type { LorebookEntryEdit, LorebookEntryRecord } from '../application/lorebook-store.js';
import { haveSameKeys } from './have-same-keys.js';

export interface MatchedEntryEdits {
  readonly created: readonly LorebookEntryEdit[];
  readonly editsById: ReadonlyMap<string, LorebookEntryEdit>;
}

type Resemblance = (record: LorebookEntryRecord, edit: LorebookEntryEdit) => boolean;

const RESEMBLANCES: readonly Resemblance[] = [
  (record, edit) => record.content === edit.content && haveSameKeys(record.keys, edit.keys),
  (record, edit) => edit.content.trim().length > 0 && record.content === edit.content,
  (record, edit) => edit.keys.length > 0 && haveSameKeys(record.keys, edit.keys),
];

export function matchEntryEdits(
  records: readonly LorebookEntryRecord[],
  edits: readonly LorebookEntryEdit[],
): MatchedEntryEdits {
  const unclaimed = new Map(records.map((record) => [record.id, record]));
  const editsById = new Map<string, LorebookEntryEdit>();
  const matched = new Set<LorebookEntryEdit>();

  function claim(id: string, edit: LorebookEntryEdit): void {
    unclaimed.delete(id);
    editsById.set(id, edit);
    matched.add(edit);
  }

  for (const edit of edits) {
    if (typeof edit.id === 'string' && unclaimed.has(edit.id)) claim(edit.id, edit);
  }

  for (const resembles of RESEMBLANCES) {
    for (const edit of edits) {
      if (edit.id !== undefined || matched.has(edit)) continue;
      const record = [...unclaimed.values()].find((candidate) => resembles(candidate, edit));
      if (record) claim(record.id, edit);
    }
  }

  return { created: edits.filter((edit) => !matched.has(edit)), editsById };
}
