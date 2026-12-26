import { isStoredObject } from '../../../platform/storage/stored-object.js';
import type { LorebookEntryEdit, LorebookEntryRecord } from '../application/lorebook-store.js';
import { matchEntryEdits } from './match-entry-edits.js';
import {
  changeWorldInfoEntry,
  createWorldInfoEntry,
  readWorldInfoEntry,
  readWorldInfoEntryWithoutSillyTavernFlags,
  usesDialect,
  type WorldInfoDialect,
} from './world-info-entry-codec.js';
import {
  createEntryNumbers,
  type ReadableEntrySlot,
  readWorldInfoSlots,
  type WorldInfoSlot,
} from './world-info-slots.js';

function readableSlots(slots: readonly WorldInfoSlot[]): ReadableEntrySlot[] {
  return slots.filter((slot) => slot.kind === 'entry');
}

function toEntryRecords(slots: readonly WorldInfoSlot[]): LorebookEntryRecord[] {
  return readableSlots(slots).map(({ entry, id }) => ({ ...readWorldInfoEntry(entry), id }));
}

export function readWorldInfoEntries(entries: unknown): LorebookEntryRecord[] {
  return toEntryRecords(readWorldInfoSlots(entries));
}

export function unreadableEntryPlaces(entries: unknown): string[] {
  return readWorldInfoSlots(entries)
    .filter((slot) => slot.kind === 'unreadable')
    .map(({ place }) => place);
}

export function mergeWorldInfoEntries(entries: unknown, edits: readonly LorebookEntryEdit[]): object {
  const slots = readWorldInfoSlots(entries);
  const readable = readableSlots(slots);
  const isKeyed = isStoredObject(entries);
  const fallbackDialect: WorldInfoDialect =
    isKeyed || readable.some(({ entry }) => usesDialect(entry, 'sillytavern')) ? 'sillytavern' : 'immersion';
  const { created, editsById } = matchEntryEdits(toEntryRecords(slots), edits);

  function mergedSlot(slot: WorldInfoSlot): [string, unknown][] {
    if (slot.kind === 'unreadable') return [[slot.place, slot.stored]];

    const fields = editsById.get(slot.id);
    if (!fields) return [];

    const read = fields.id === undefined ? readWorldInfoEntryWithoutSillyTavernFlags : readWorldInfoEntry;
    return [[slot.place, changeWorldInfoEntry(slot.entry, { fallbackDialect, fields, shown: read(slot.entry) })]];
  }

  const nextNumber = createEntryNumbers([...slots.map(({ place }) => place), ...readable.map(({ id }) => id)]);
  const merged = [
    ...slots.flatMap(mergedSlot),
    ...created.map((fields): [string, unknown] => {
      const uid = nextNumber();
      return [String(uid), createWorldInfoEntry(uid, fallbackDialect, fields)];
    }),
  ];
  return isKeyed ? Object.fromEntries(merged) : merged.map(([, stored]) => stored);
}
