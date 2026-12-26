import { LOREBOOK_ENTRY_PRIORITY_MAX, LOREBOOK_ENTRY_PRIORITY_MIN } from '@immersion/contracts/fields';

import { trimmedTexts } from '../../../platform/storage/trimmed-texts.js';
import type { LorebookEntryFields } from '../application/lorebook-store.js';

export type WorldInfoDialect = 'immersion' | 'sillytavern';

export type StoredEntry = Readonly<Record<string, unknown>>;

type DialectField = 'enabled' | 'keys' | 'priority';

const DIALECTS: readonly WorldInfoDialect[] = ['immersion', 'sillytavern'];

const FIELD_NAMES: Record<WorldInfoDialect, Record<DialectField, string>> = {
  immersion: { enabled: 'enabled', keys: 'keys', priority: 'priority' },
  sillytavern: { enabled: 'disable', keys: 'key', priority: 'order' },
};

const SILLYTAVERN_ENTRY_DEFAULTS = {
  comment: '',
  constant: false,
  keysecondary: [],
  position: 0,
  selective: true,
} as const;

const STORED_YES: ReadonlySet<unknown> = new Set([true, 1, 'true', '1']);
const STORED_NO: ReadonlySet<unknown> = new Set([false, 0, 'false', '0']);

function readTexts(stored: unknown): string[] {
  return trimmedTexts(Array.isArray(stored) ? stored : [stored]);
}

function readKeys(entry: StoredEntry): string[] {
  const keys = readTexts(entry.keys);
  return keys.length > 0 ? keys : readTexts(entry.key);
}

function readNumber(stored: unknown): number | null {
  const value = typeof stored === 'string' && stored.trim().length > 0 ? Number(stored) : stored;
  return typeof value === 'number' && !Number.isNaN(value) ? value : null;
}

function readPriority(entry: StoredEntry): number {
  const stored = Math.trunc(readNumber(entry.priority) ?? readNumber(entry.order) ?? 0);
  return Math.min(LOREBOOK_ENTRY_PRIORITY_MAX, Math.max(LOREBOOK_ENTRY_PRIORITY_MIN, stored));
}

export function readWorldInfoEntry(entry: StoredEntry): LorebookEntryFields {
  return {
    content: typeof entry.content === 'string' ? entry.content : '',
    enabled: !STORED_NO.has(entry.enabled) && !STORED_YES.has(entry.disable),
    keys: readKeys(entry),
    priority: readPriority(entry),
  };
}

export function readWorldInfoEntryWithoutSillyTavernFlags(entry: StoredEntry): LorebookEntryFields {
  return readWorldInfoEntry({ ...entry, disable: undefined, order: undefined });
}

function storedValue(field: DialectField, dialect: WorldInfoDialect, fields: LorebookEntryFields): unknown {
  if (field === 'enabled' && dialect === 'sillytavern') return !fields.enabled;
  return fields[field];
}

export function usesDialect(entry: StoredEntry, dialect: WorldInfoDialect): boolean {
  return Object.values(FIELD_NAMES[dialect]).some((name) => Object.hasOwn(entry, name));
}

function dialectOf(entry: StoredEntry, fallback: WorldInfoDialect): WorldInfoDialect {
  if (usesDialect(entry, 'sillytavern')) return 'sillytavern';
  return usesDialect(entry, 'immersion') ? 'immersion' : fallback;
}

function sameKeys(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

export interface WorldInfoEntryChange {
  readonly fallbackDialect: WorldInfoDialect;
  readonly fields: LorebookEntryFields;
  readonly shown: LorebookEntryFields;
}

export function changeWorldInfoEntry(
  entry: StoredEntry,
  { fallbackDialect, fields, shown }: WorldInfoEntryChange,
): StoredEntry {
  const changed: Record<string, unknown> = { ...entry };

  function write(field: DialectField): void {
    const held = DIALECTS.filter((dialect) => Object.hasOwn(entry, FIELD_NAMES[dialect][field]));
    for (const dialect of held.length > 0 ? held : [dialectOf(entry, fallbackDialect)]) {
      changed[FIELD_NAMES[dialect][field]] = storedValue(field, dialect, fields);
    }
  }

  if (fields.content !== shown.content) changed.content = fields.content;
  if (fields.enabled !== shown.enabled) write('enabled');
  if (!sameKeys(fields.keys, shown.keys)) write('keys');
  if (fields.priority !== shown.priority) write('priority');
  return changed;
}

export function createWorldInfoEntry(uid: number, dialect: WorldInfoDialect, fields: LorebookEntryFields): StoredEntry {
  const names = FIELD_NAMES[dialect];
  return {
    uid,
    ...(dialect === 'sillytavern' ? SILLYTAVERN_ENTRY_DEFAULTS : {}),
    [names.keys]: storedValue('keys', dialect, fields),
    content: fields.content,
    [names.enabled]: storedValue('enabled', dialect, fields),
    [names.priority]: storedValue('priority', dialect, fields),
  };
}
